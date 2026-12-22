"""D785 (P274): one flow for every brief, proved on offline runs (Ask 9 and the Properties of the D785 project).

Three briefs that once took three paths (a web page, a written plan, a script) run through the same functions in the same order:
Identity, Adaptation, Priority, Coordination, the builders (W-n) and Audit, to Done, with realization on (the app's default) and off.
Priority's envelope funds each workflow at least at Adaptation's estimate, and the cost charged is the granted limit, or the estimate
when no limit was granted (S3: no rate card). A project brief, the host's own output, reaches Done on its own path through the same
five functions. And a new run's state holds one output definition: the generic folder filled with the declared name, or a host output."""
import json
import os

import pytest

from test_engine_host import events, j2  # noqa: F401  (the host's J2 fixture, for the project run)
from test_engine_patches import fresh_j2
from test_one_path_d780 import BRIEFS, NAMES, _run

FLOW = ["identity", "adaptation", "priority", "coordination", "builder", "audit"]


def kind(fn):
    """The function kind of a call: a builder's calls carry their workflow id (W-1, W-2, ...)."""
    return "builder" if str(fn).startswith("W-") else str(fn)


def shape(run):
    """The run's calls as function kinds with each repeat in a row folded into one (a second J2.a call after the Requester's answers, two
    Adaptation steps of one proposal, one builder after another): the order the functions hand on to each other."""
    out = []
    for k in (kind(c["fn"]) for c in run.call_log):
        if not out or out[-1] != k:
            out.append(k)
    return out


@pytest.fixture(scope="module", params=["1", "0"], ids=["realization_on", "realization_off"])
def runs(request, tmp_path_factory):
    base = tmp_path_factory.mktemp(f"one-flow-{request.param}")
    with fresh_j2(base, J2_TYPES_DIR=base / "types", J2_REALIZATION=request.param) as mod:
        mp = pytest.MonkeyPatch()
        try:
            yield mod, {k: _run(mod, base, mp, BRIEFS[k], i, NAMES[k]) for i, k in enumerate(sorted(BRIEFS))}
        finally:
            mp.undo()


def test_three_briefs_reach_done_through_the_same_functions_in_the_same_order(runs):
    _, by = runs
    for k, run in by.items():
        assert run.outcome and run.outcome.startswith("Done"), (k, run.outcome)
        assert list(dict.fromkeys(kind(c["fn"]) for c in run.call_log)) == FLOW, (k, [c["fn"] for c in run.call_log])
    shapes = {k: shape(run) for k, run in by.items()}
    assert shapes["page"] == shapes["plan"] == shapes["script"], shapes
    assert shapes["page"][0] == "identity" and shapes["page"][-2:] == ["audit", "identity"], "Identity declares done on Audit's evidence"


def test_priority_funds_each_workflow_at_least_at_its_estimate_and_the_charge_is_the_grant(runs):
    """Property (precondition and invariant): a registered workflow has Priority's envelope; its money_limit is at least Adaptation's
    estimate, and what is charged is the granted limit (granted(): the limit, else the estimate). The run's spend is their sum."""
    mod, by = runs
    for k, run in by.items():
        wfs = [w for w in run.workflows if w.get("charged")]
        assert wfs, k
        for w in wfs:
            limit, est = w["envelope"]["money_limit"], w["estimate"]
            assert est > 0 and limit >= est, (k, w["id"], limit, est)
            assert w["cost"] == mod.granted(w) == (limit if limit > 0 else est), (k, w["id"])
        assert run.spent == sum(w["cost"] for w in wfs), (k, run.spent, [w["cost"] for w in wfs])
        assert any(m["who"] == "priority" for m in run.chat), k


def test_a_new_runs_state_holds_one_output_definition(runs):
    """Property (state): the run's output is the generic folder filled with the declared name (out["output"] is "folder"); no page,
    agent or document form is in its state, and its saved files say the same."""
    mod, by = runs
    for k, run in by.items():
        assert run.out["output"] == "folder", (k, run.out.get("output"))
        assert run.out["label"] == NAMES[k][1] and run.output == NAMES[k][0]
        assert run.out.get("form") in (None, mod.j2_types.FORM), (k, run.out.get("form"))
        assert run.folder and not run.doc
        assert not mod.j2_types.pre_d780(run.dir), "a new run is never read as an old one"
        assert json.loads(open(os.path.join(run.dir, "deliverables.json"), encoding="utf-8").read())["deliverables"] == [NAMES[k][0]]
        summary = json.loads(open(os.path.join(run.dir, "summary.json"), encoding="utf-8").read())
        head = json.loads(open(os.path.join(run.dir, "chat.jsonl"), encoding="utf-8").readline())
        snap = run.snapshot(0)
        dead = ("fixes", "j2_fixes", "force_question", "has_templates")      # D785 (F6): the keys of deleted features are not written
        assert not [x for x in dead if x in summary or x in head or x in snap], (k, [x for x in dead if x in summary or x in head or x in snap])


def test_a_new_folder_run_with_an_html_file_in_its_site_folder_is_not_read_as_old(runs, tmp_path):
    """D785 (F7): the mark of a run of the one path (deliverables.json's ONE_PATH) comes before the file test, so a new run that ever
    holds index.html or v<n>.html in its site/ folder still continues; without the mark the same folder reads as a page run."""
    import shutil
    mod, by = runs
    run = next(iter(by.values()))
    copy = tmp_path / os.path.basename(run.dir)
    shutil.copytree(run.dir, copy)
    (copy / "site").mkdir(exist_ok=True)
    (copy / "site" / "index.html").write_text("<!doctype html><p>copied</p>", encoding="utf-8")
    assert not mod.j2_types.pre_d780(str(copy))
    dv = json.loads((copy / "deliverables.json").read_text(encoding="utf-8"))
    dv.pop(mod.j2_types.ONE_PATH)
    (copy / "deliverables.json").write_text(json.dumps(dv), encoding="utf-8")
    assert mod.j2_types.pre_d780(str(copy)), "the html test still marks a page run saved before D780"


def test_after_done_every_done_when_item_has_an_audit_row_the_files_are_in_the_folder_and_the_report_exists(runs):
    """Property (postcondition): after Done every done-when item has a row in the last audit, the deliverable's files are in its
    folder, and report.md is written."""
    _, by = runs
    for k, run in by.items():
        items = run.goal["done_when"]
        rows = {r["criterion"] for r in run.audits[-1]["results"]}
        assert set(items) <= rows, (k, set(items) - rows)
        folder = os.path.join(run.dir, NAMES[k][0])
        assert os.path.isdir(folder) and os.listdir(folder), k
        assert os.path.isfile(os.path.join(run.dir, "report.md")), k



def test_a_project_brief_reaches_done_on_its_own_path_through_the_same_five_functions(j2, make_run_dir):
    """Must not break: project work (the host's own output, J2_OUTPUT=project) keeps its sectioned-document path and still reaches Done
    through Identity, Adaptation, Priority, Coordination, the builders and Audit, in that order."""
    from test_engine_project import BRIEF, PROJECT, go
    from sutra_app.engine.capabilities import project as project_module
    project_module.bind_data_dir(None)
    try:
        run_dir = make_run_dir(user_text=BRIEF, settings=PROJECT)
        go(run_dir)
    finally:
        project_module.bind_data_dir(None)
    ended = events(run_dir)[-1]
    assert ended["t"] == "run.ended" and ended["status"] in ("done", "done_with_open_items"), ended
    fns = [json.loads(line)["fn"] for line in (run_dir / "calls.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    assert list(dict.fromkeys(kind(f) for f in fns)) == FLOW, fns
    assert json.loads((run_dir / "summary.json").read_text())["output_type"] == "project"
    assert (run_dir / "project.md").is_file() and (run_dir / "report.md").is_file()
