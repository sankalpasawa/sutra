"""P56 (D472): documents come from the judged plan, never from a document chain; every passed workflow output is an artifact.
`-k p56_` selects all. Made-up data only; no network, no model."""
import json
import os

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


def test_p56_picker_pins_no_document(j2, monkeypatch):
    from sutra_app.engine import capabilities
    from sutra_app.engine.api import settings
    capabilities.register(j2)      # D591: the one document-form output left is project work, a host's own type: it is there only once registered
    monkeypatch.setattr(settings, "_types", lambda: j2.j2_types)      # the picker reads this module's types, not another test's registrations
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


# ---------------------------------------------------------------------------------------------- Task 4: one product, its documents
@pytest.fixture
def make_run_ft(j2ft, tmp_path):
    n = [0]

    def make(**kw):
        n[0] += 1
        return j2ft.J2Run(run_dir=tmp_path / "runs" / f"j2-20261201-1100{n[0]:02d}-7f3a", **kw)
    return make


def planned_docs(j2, make_run, monkeypatch, types, documents=(), sends=(), brief="A brief for Campus Notes."):
    """A run whose charter (Identity's: P148, D625) names these documents (files) and these sends, and whose offline Adaptation
    chooses these deliverables after it."""
    run = make_run()
    run.post("user", brief)
    run.request, run.mock_deliverables = brief, list(types)      # a name, or {"type", "new"} for a new type
    run._charter_wants({"documents": [{"file": f, "why": "the brief asks"} for f in documents], "sends": list(sends)})
    return run


def choose(run):
    """P148 (D625): nothing is planned before the charter; Adaptation chooses the output after it. True to go on, None when
    the run stopped or waits on the Requester."""
    run._plan_stages()
    run.goal = run.goal or {"statement": run.request, "done_when": ["one", "two", "three"]}
    return run._choose_output()


def texts(run):
    return [str(m.get("text") or "") for m in run.chat]


def test_p56_plan_app_plus_documents(j2ft, make_run_ft, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = planned_docs(j2ft, make_run_ft, monkeypatch, [FT], documents=["prd.md", "hld.md"])
    assert choose(run) is True
    assert run.output == FT and run.stages == [] and not run.doc
    assert [d["file"] for d in run.run_documents] == ["prd.md", "hld.md"]
    assert not any("each from the one before" in t for t in texts(run))


def test_p56_plan_doc_type_named_anyway(j2, make_run, monkeypatch):
    run = planned_docs(j2, make_run, monkeypatch, ["prd", "website"])      # D591: "prd" is no type any more: a name the plan was never offered is ignored
    choose(run)
    assert run.output == "website" and "prd" not in run.stages and not run.doc and run.run_documents == []


def test_p56_plan_second_product_noted(j2ft, make_run_ft, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = planned_docs(j2ft, make_run_ft, monkeypatch, ["website", FT])
    choose(run)
    assert run.output == "website" and f"Only one product is built per run: {FT} is left out." in texts(run)


def test_p56_plan_documents_only_tools_off(j2, make_run, monkeypatch):
    """P146 (D617, SUT-68): with builder tools off a writing-only brief is still planned as the documents product (its builders write through one
    plain reply each, test_docs_without_tools.py); before, the run stopped here."""
    run = planned_docs(j2, make_run, monkeypatch, ["prd"], documents=["prd.md"])
    assert not j2.llm.tools_on()
    assert choose(run) is True      # P148 (D625): Adaptation's choice after the charter
    assert run.output == "documents" and [d["file"] for d in run.run_documents] == ["prd.md"]
    assert not any("needs builder tools" in t for t in texts(run))
    assert not run.doc and run.stages == []


def test_p56_plan_send_needs_a_file(j2, make_run, monkeypatch):
    run = planned_docs(j2, make_run, monkeypatch, ["website"], sends=["send_email"])
    choose(run)
    assert any("A send needs a written file to send; nothing will be sent." in t for t in texts(run)) and run.stages == []


def test_p56_plan_send_after_documents(j2, make_run, monkeypatch):
    run = planned_docs(j2, make_run, monkeypatch, ["website"], documents=["prd.md"], sends=["send_email"])
    choose(run)
    assert run.stages == ["website", "send_email"] and run.output == "website"


def local_doc_types(j2local, monkeypatch, *names):
    """Local types of the document form, made before D472 (such as the beta's operating_design): D591 left no document type in types.json."""
    with monkeypatch.context() as m:
        m.setattr(j2local.j2_types, "create_problems", lambda *a, **k: [])
        for n in names:
            j2local.j2_types.create(n, n.replace("_", " ").capitalize(), ["Scope"], f"{n}.md", form="document")


def test_p56_j2_output_doc_type_ignored(j2local, tmp_path, monkeypatch):
    local_doc_types(j2local, monkeypatch, "operating_design")
    monkeypatch.setenv("J2_OUTPUT", "operating_design")
    run = j2local.J2Run(run_dir=tmp_path / "runs" / "j2-20261201-120001-7f3a")
    assert run.output == "operating_design"      # the start page's choice is read when the run starts
    run2 = planned_docs(j2local, lambda: run, monkeypatch, ["website"])
    choose(run2)
    assert run.output == "website" and not run.doc
    assert sum("a document type; Adaptation decides what is built after the charter" in t for t in texts(run)) == 1


# ---------------------------------------------------------------------------------------------- Task 5: each named document written once
def test_p56_fault_unwritten_document(j2):
    plan = {"workflows": [{"name": "a", "writes": ["x/prd.md"]}, {"name": "b", "writes": ["design.md"]},
                          {"name": "c", "writes": ["design.md"]}]}
    f = j2.j2_realization.document_faults(plan, [{"file": "prd.md"}, {"file": "hld.md"}, {"file": "design.md"}])
    assert f == ["document hld.md is written by no workflow", "document design.md is written by 2 workflows (b, c)"]
    assert j2.j2_realization.document_faults(plan, []) == []


def test_p56_plan_format_asks_writes_only_with_documents(j2):
    R = j2.j2_realization
    assert '"writes"' not in R.plan_fmt() and '"writes"' in R.plan_fmt(writes=True) and '"writes"' in R.plan_fmt(writes=True, revise=True)
    assert R.plan_task({"statement": "x", "done_when": ["a"]}, False) == R.plan_task({"statement": "x", "done_when": ["a"]}, False, writes=False)


def test_p56_plan_goal_checks_documents(j2):
    R = j2.j2_realization
    goal = {"statement": "x", "done_when": ["prd.md states the problem"]}
    r = R.plan_goal(goal, web=False, log=lambda m: None, documents=[{"file": "prd.md", "why": "w"}], mocks=R.default_mocks(goal))
    assert "document prd.md is written by no workflow" in r["plan_faults"]      # a plan that writes no document
    r = R.plan_goal(goal, web=False, log=lambda m: None, documents=[{"file": "prd.md", "why": "w"}])
    assert not [f for f in r["plan_faults"] if "prd.md" in f]      # the offline plan writes it


def test_p56_proposal_rows_carry_writes(j2):
    R = j2.j2_realization
    r = {"plan": {"workflows": [{"name": "Write PRD", "stage": "product", "writes": ["prd.md"], "inputs_from": [], "delivers": [1]}]},
         "held": {}, "scores": {}}
    rows, _ = R.proposal_brief(r)
    assert rows[0]["writes"] == ["prd.md"]


def test_p56_note_only_when_documents(j2ft, make_run_ft, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = make_run_ft()
    run._apply_output(FT)
    run.goal = {"statement": "x", "done_when": ["a"]}
    assert "THE BRIEF ASKS FOR THESE DOCUMENTS" not in run._real_note()
    run.run_documents = [{"file": "prd.md", "why": "the brief asks for it"}]
    note = run._real_note()
    assert "THE BRIEF ASKS FOR THESE DOCUMENTS" in note and "prd.md (the brief asks for it)" in note


def test_p56_identity_lists_documents(j2ft, make_run_ft):
    run = make_run_ft()
    run._apply_output(FT)
    assert "THE BRIEF ASKS FOR THESE DOCUMENTS" not in run._intake_documents()
    run.run_documents = [{"file": "prd.md", "why": "w"}]
    assert "prd.md" in run._intake_documents() and "one done-when item for each" in run._intake_documents()


# ---------------------------------------------------------------------------------------------- Task 6: end to end, offline
def test_p56_default_mock_plan_writes_named_documents(j2):
    R = j2.j2_realization
    goal = {"statement": "x", "done_when": ["main.py runs", "prd.md states the problem and the users"]}
    p = json.loads(R.default_mocks(goal, [{"file": "prd.md", "why": "w"}, {"file": "notes.md", "why": "w"}])["plan"](0))
    assert R.document_faults(p, [{"file": "prd.md"}, {"file": "notes.md"}]) == []
    writer = next(w for w in p["workflows"] if "prd.md" in (w.get("writes") or []))
    assert 2 in writer["delivers"]


def test_p56_agent_run_writes_named_document_inside_folder(j2ft, tmp_path, monkeypatch):
    from test_engine_patches import say
    from pathlib import Path
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    monkeypatch.setenv("J2_REALIZATION", "1")
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setattr(j2ft, "MAX_TURNS", 300)
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-090001-7f3a")
    run.mock_deliverables, run.mock_sends = [FT], []      # P148 (D625): Adaptation's choice, after Identity's charter
    run.mock_documents = [{"file": "prd.md", "why": "the brief asks for a short PRD"}]      # Identity records the document
    say(run, "A script that greets people by name, with a test. Also write a short PRD.", timeout=240)
    assert [d["file"] for d in run.run_documents] == ["prd.md"] and not run.doc and run.output == FT, [(m["who"], m["text"][:100]) for m in run.chat][:12]
    assert run.real and "document prd.md is written by no workflow" not in run.real["plan_faults"]
    writers = [w for w in run._all_wfs() if any(o == "prd.md" or o.endswith("/prd.md") for o in w.get("outputs") or [])]
    assert len(writers) == 1, [w.get("outputs") for w in run._all_wfs()]
    # the offline realization mock gives a folder run's other workflows index.html, so the mock run never ends Done: the
    # named document's writer is built here by the mock tools builder, as the run would build it
    run._mock_tools(writers[0], run._out_dir())
    assert (Path(run._out_dir()) / "prd.md").is_file() and (Path(run._out_dir()) / "prd.md").read_text(encoding="utf-8").startswith("# prd")
    assert not (Path(run.dir) / "documents.json").exists() and not list(Path(run.dir).glob("stage-*.json"))


# ---------------------------------------------------------------------------------------------- Task 7: a send reads the named document
def test_p56_send_source_is_the_newest_named_document(j2ft, make_run_ft, monkeypatch):
    from pathlib import Path
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = make_run_ft()
    run._apply_output(FT)
    assert run._send_source() is None
    run.run_documents = [{"file": "prd.md", "why": "w"}, {"file": "plan.md", "why": "w"}]
    out = Path(run._out_dir())
    out.mkdir(parents=True, exist_ok=True)
    (out / "plan.md").write_text("# Plan\n", encoding="utf-8")
    os.utime(out / "plan.md", (1, 1))
    (out / "prd.md").write_text("# PRD\n", encoding="utf-8")
    src = run._send_source()
    assert src["file"] == f"{FT}/prd.md" and os.path.isfile(os.path.join(run.dir, src["file"]))


def test_p56_send_after_documents_sends_the_named_document(j2ft, make_run_ft, monkeypatch):
    from pathlib import Path
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    monkeypatch.setenv("J2_TEST_SLACK_TARGET", "U0TEST")
    run = make_run_ft()
    run._apply_output(FT)
    run.run_documents = [{"file": "prd.md", "why": "w"}]
    Path(run._out_dir()).mkdir(parents=True, exist_ok=True)
    (Path(run._out_dir()) / "prd.md").write_text("# PRD\n\nThe problem.\n", encoding="utf-8")
    run.stages, run.stage_i = [FT, "send_slack_message"], 1
    monkeypatch.setattr(run, "_advance", lambda i: True)
    run._deed_stage("send_slack_message")
    rec = [r for r in map(json.loads, open(os.path.join(run.dir, "receipts.jsonl"), encoding="utf-8"))
           if r.get("type") == "deed-send-record"][-1]
    assert rec["artifact"] == f"{FT}/prd.md" and not rec.get("refused"), rec


# ---------------------------------------------------------------------------------------------- Task 8: an artifact row per passed output
def test_p56_output_passed_writes_a_line_per_file(j2ft, make_run_ft, monkeypatch):
    from pathlib import Path
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = make_run_ft()
    run._apply_output(FT)
    run.run_documents = [{"file": "triage_rules.md", "why": "w"}]
    Path(run._out_dir()).mkdir(parents=True, exist_ok=True)
    (Path(run._out_dir()) / "triage_rules.md").write_text("# Rules\n", encoding="utf-8")
    w = {"id": "W-4", "name": "Set triage rules", "stage": "product", "certainty": "analyze",
         "outputs": [f"{FT}/triage_rules.md", f"{FT}/missing.md"]}
    lines = run._output_passed(w)
    assert [(x["workflow"], x["file"], x["stage"], x["zone"], x["document"]) for x in lines] == [
        ("W-4", f"{FT}/triage_rules.md", "product", "analyze", True)]
    saved = [json.loads(x) for x in open(os.path.join(run.dir, "workflow_artifacts.jsonl"), encoding="utf-8")]
    assert saved == lines and len(saved[0]["sha256"]) == 64 and saved[0]["product"] == FT


def test_p56_rows_same_file_two_workflows(j2, tmp_path):
    d = tmp_path / "run"
    (d / "app").mkdir(parents=True)
    (d / "app" / "research.md").write_text("# R\n", encoding="utf-8")
    base = {"stage": "technical_research", "zone": "analyze", "file": "app/research.md", "size": 3, "product": "app", "document": False}
    lines = [{**base, "workflow": "W-1", "workflow_name": "a", "sha256": "1" * 64, "time": "t1"},
             {**base, "workflow": "W-2", "workflow_name": "b", "sha256": "2" * 64, "time": "t2"}]
    (d / "workflow_artifacts.jsonl").write_text("".join(json.dumps(x) + "\n" for x in lines), encoding="utf-8")
    rs = [r for r in j2.j2_artifacts.rows(str(d)) if r.get("file") == "app/research.md"]
    assert len(rs) == 1 and (rs[0]["workflow"], rs[0]["workflows"]) == ("W-2", ["W-1", "W-2"])
    assert [(x["workflow"], x["version"]) for x in rs[0]["writes"]] == [("W-1", 1), ("W-2", 2)]


def test_p56_workflow_artifacts_is_a_known_record():
    from sutra_app.library.records import RECORD_FAMILIES, check_record
    assert RECORD_FAMILIES["workflow_artifacts.jsonl"] == "run_file.object"
    check_record("workflow_artifacts.jsonl", {"workflow": "W-1", "file": "app/a.md", "sha256": "0" * 64})


# ---------------------------------------------------------------------------------------------- Task 9: the library keeps passed outputs
def test_p56_passed_outputs_reach_the_library(j2ft, make_run_ft, monkeypatch, tmp_path):
    from pathlib import Path
    from sutra_app.engine import artifact_store
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    lib = tmp_path / "shared-library"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(lib))
    run = make_run_ft()
    run._apply_output(FT)
    out = Path(run._out_dir())
    out.mkdir(parents=True, exist_ok=True)
    (out / "design.md").write_text("# Design\n", encoding="utf-8")
    (out / ".env").write_text("TOKEN=1", encoding="utf-8")
    w = {"id": "W-6", "name": "Design the parts", "stage": "engineering", "certainty": "analyze", "completion_check": "design.md names every part",
         "outputs": [f"{FT}/design.md", f"{FT}/.env"]}
    run._output_passed(w)
    listed = artifact_store.listing(str(lib))
    assert [x["slug"] for x in listed] == [artifact_store.slug(FT, "design.md", os.path.basename(run.dir))]      # each run its own
    meta = artifact_store.item(str(lib), listed[0]["slug"], 1)["meta"]
    assert (meta["workflow"], meta["stage"], meta["zone"], meta["done_test"], meta["run"]) == (
        "W-6", "engineering", "analyze", "design.md names every part", os.path.basename(run.dir))
    assert [e for e in run.events if e.get("type") == "library_skipped" and ".env" in json.dumps(e)]


# ---------------------------------------------------------------------------------------------- Task 10: the library page lists them
def test_p56_catalog_lists_library_artifacts_for_every_team(j2, monkeypatch, tmp_path):
    from types import SimpleNamespace
    from sutra_app.engine import artifact_store, views
    lib = tmp_path / "shared"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(lib))
    for team, name in (("pulse", "triage_rules.md"), ("brew", "menu_rules.md")):
        f = tmp_path / name
        f.write_text(f"# {name}\n", encoding="utf-8")
        artifact_store.store(str(lib), str(f), "app", f"app/{name}", {"team": team, "workflow": "W-1", "stage": "product", "zone": "analyze"})
    body = json.loads(views.VIEWS["catalog"](SimpleNamespace(library=None, runs_dir=None), {}).body)
    rows = {r["slug"]: r for r in body["library_artifacts"]}
    assert set(rows) == {"app--triage-rules-md", "app--menu-rules-md"}
    assert {r["latest"]["team"] for r in rows.values()} == {"pulse", "brew"}
    assert rows["app--triage-rules-md"]["text"] == "# triage_rules.md\n"


def test_p56_library_page_has_the_outputs_shelf():
    from pathlib import Path
    page = (Path(__file__).resolve().parents[2] / "sutra_app" / "ui" / "pages" / "j2_ui.html").read_text(encoding="utf-8")
    assert 'data-catview="outputs"' in page and "library_artifacts" in page and '"out|"' in page


# ---------------------------------------------------------------------------------------------- Task 11: Documents tab and old runs
def test_p56_named_documents_get_a_docx(j2ft, make_run_ft, monkeypatch):
    from pathlib import Path
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = make_run_ft()
    run._apply_output(FT)
    run.run_documents = [{"file": "prd.md", "why": "w"}, {"file": "never_written.md", "why": "w"}]
    Path(run._out_dir()).mkdir(parents=True, exist_ok=True)
    (Path(run._out_dir()) / "prd.md").write_text("# PRD\n\n## Problem\n\nPatients wait.\n", encoding="utf-8")
    assert run._export_documents() == [f"{FT}/prd.docx"]
    assert (Path(run._out_dir()) / "prd.docx").is_file()


def test_p56_docs_tab_lists_a_new_runs_named_documents(j2, tmp_path):
    from types import SimpleNamespace
    from sutra_app.engine import views
    d = tmp_path / "runs" / "j2-20261202-130001-7f3a"
    (d / "app").mkdir(parents=True)
    (d / "app" / "prd.md").write_text("# PRD\n", encoding="utf-8")
    (d / "app" / "main.py").write_text("print(1)\n", encoding="utf-8")
    lines = [{"workflow": "W-2", "workflow_name": "Write the PRD", "stage": "product", "zone": "analyze", "file": "app/prd.md",
              "sha256": "1" * 64, "size": 6, "time": "t", "product": "app", "document": True},
             {"workflow": "W-3", "workflow_name": "Build", "stage": "build", "zone": "operate", "file": "app/main.py",
              "sha256": "2" * 64, "size": 9, "time": "t", "product": "app", "document": False}]
    (d / "workflow_artifacts.jsonl").write_text("".join(json.dumps(x) + "\n" for x in lines), encoding="utf-8")
    body = json.loads(views.docs(SimpleNamespace(mode="saved", dir=str(d), extras=None), {}).body)
    assert list(body) == ["app/prd.md"] and body["app/prd.md"]["text"] == "# PRD\n" and body["app/prd.md"]["workflows"] == ["W-2"]


# ---------------------------------------------------------------------------------------------- final review fixes
def test_p56_fix_website_only_plan_has_no_deliverable_fault(j2):
    R = j2.j2_realization
    types = R.type_list()
    web = next(t for t in types if t["name"] == "website")
    assert web["needs"] == [] and web["after"] == []      # hld and lld are not offered, so nothing is needed first
    p = {"deliverables": [{"type": "website", "why": "w"}], "workflows": [{"name": "a", "serves": "website"}]}
    assert R.deliverable_faults(p, types) == []


def test_p56_fix_page_run_named_document_is_flagged_exported_and_sent(j2, make_run, tmp_path):
    from pathlib import Path
    run = make_run()
    run._apply_output("website")
    run.run_documents = [{"file": "prd.md", "why": "w"}]
    (Path(run.dir) / "site").mkdir(parents=True, exist_ok=True)
    (Path(run.dir) / "site" / "prd.md").write_text("# PRD\n", encoding="utf-8")
    lines = run._output_passed({"id": "W-2", "name": "Write PRD", "outputs": ["prd.md"]})
    assert [(x["file"], x["document"]) for x in lines] == [("site/prd.md", True)]
    assert run._send_source()["file"] == "site/prd.md"
    assert run._export_documents() == ["site/prd.docx"]


def test_p56_fix_output_outside_the_run_is_never_read(j2, make_run, tmp_path):
    secret = tmp_path / "outside.md"
    secret.write_text("# not the run's\n", encoding="utf-8")
    run = make_run()
    run._apply_output("website")
    for bad in (str(secret), str(secret).replace("\\", "/"), "../outside.md", "site/../../outside.md"):
        assert run._output_passed({"id": "W-1", "name": "x", "outputs": [bad]}) == [], bad


def test_p56_fix_dropped_document_types_become_documents(j2local, tmp_path, monkeypatch):
    local_doc_types(j2local, monkeypatch, "operating_design", "run_book")
    run = planned_docs(j2local, lambda: j2local.J2Run(run_dir=tmp_path / "runs" / "j2-20261201-120011-7f3a"), monkeypatch,
                       ["operating_design", "run_book"])
    monkeypatch.setattr(j2local.llm, "tools_on", lambda: True)
    choose(run)
    assert [d["file"] for d in run.run_documents] == ["operating_design.md", "run_book.md"] and run.output == "documents" and not run.doc


def test_d591_a_retired_chain_type_named_by_the_plan_is_no_document_and_no_product(j2, make_run, monkeypatch):
    """prd, hld and lld are no types any more: a plan that names only them has named nothing J2 can build, and the run says so."""
    run = planned_docs(j2, make_run, monkeypatch, ["prd", "hld", "lld"])
    monkeypatch.setattr(j2.llm, "tools_on", lambda: True)
    assert choose(run) is None
    assert run.run_documents == [] and str(run.outcome).startswith("Stopped: Adaptation chose nothing J2 can build")


def test_p56_fix_follow_up_keeps_the_named_documents(j2, tmp_path):
    from sutra_app.engine import rehydrate
    old = tmp_path / "runs" / "j2-20261202-140001-7f3a"
    old.mkdir(parents=True)
    (old / "deliverables.json").write_text(json.dumps({"plan": {"documents": [{"file": "prd.md", "why": "w"}]}}), encoding="utf-8")
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-140002-7f3a")
    rehydrate.restore_documents(run, str(old))
    assert run.run_documents == [{"file": "prd.md", "why": "w"}]
