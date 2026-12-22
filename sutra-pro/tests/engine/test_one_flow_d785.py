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



def test_the_script_brief_builds_a_script_and_a_test_that_passes_and_the_others_keep_their_files(runs):
    """Review F2: the offline team is the wiring's proof, not the prompts'. The script brief ("... with a test") gets a charter that lists
    main.py and test_main.py with the test named; the scripted builder writes a script that runs and a test that imports it; code's own
    rerun of the test passed (C2), and so does running it here. The plan and the page keep their item files and write no Python."""
    import subprocess
    import sys
    _, by = runs
    run = by["script"]
    folder = os.path.join(run.dir, NAMES["script"][0])
    assert run.goal.get("files") == ["main.py", "test_main.py"] and run.goal.get("test") == "test_main.py", run.goal
    assert {"main.py", "test_main.py"} <= set(os.listdir(folder)), os.listdir(folder)
    c2 = next(c for c in run.audits[-1]["conditions"] if c["id"] == "C2")
    assert c2["met"] is True and "code reran the test itself" in c2["evidence"] and "exited 0" in c2["evidence"], c2
    done = subprocess.run([sys.executable, "test_main.py"], cwd=folder, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and "1 test passed" in done.stdout, done.stdout + done.stderr
    ran = subprocess.run([sys.executable, "main.py", "x"], cwd=folder, capture_output=True, text=True, timeout=60)
    assert ran.returncode == 0, ran.stderr
    for k in ("page", "plan"):
        files = os.listdir(os.path.join(by[k].dir, NAMES[k][0]))
        assert any(f.startswith("item-") and f.endswith(".md") for f in files) and not any(f.endswith(".py") for f in files), (k, files)


def test_the_charter_items_come_from_the_brief_and_the_dispute_is_neutral(runs):
    """Review F2: the Requester's answers ("Option 2") fill no done-when item; the scripted Adaptation-Priority dispute is about one extra
    workflow (a summary): Priority's COUNTER refuses it, Adaptation revises twice, Identity rules a split by the charter's standards (the
    validator keeps Priority's refusal of the summary). No
    story or animation is left in the offline team's words."""
    mod, by = runs
    for k, run in by.items():
        assert not [d for d in run.goal["done_when"] if "Option" in d], (k, run.goal["done_when"])
        text = " ".join(m.get("text") or "" for m in run.chat).lower()
        assert "stories" not in text and "animation" not in text, k
    plain = [run for run in by.values() if not run.realization]
    for run in plain:      # realization off: the scripted cycle-1 plan carries the extra workflow, so the dispute runs
        said = [m for m in run.chat if m["who"] == "priority" and m.get("decision") == "counter"]
        assert said and "summary serves no done-when item" in said[0]["text"], [m["text"] for m in run.chat if m["who"] == "priority"]
        revised = [m for m in run.chat if m["who"] == "adaptation" and "summary" in (m.get("text") or "").lower()]
        assert len(revised) >= 2, [m["text"] for m in revised]
        ruled = [m for m in run.chat if m["who"] == "identity" and "Clause: standards" in (m.get("text") or "")]
        # the split names the summary, and the validator still holds Priority's refusal of it (priority_refused), as it held the
        # website script's stories before D785: the same calls, the same registration
        assert ruled and [r for r in run.rejections if r["workflow"] == mod.MOCK_EXTRA[0] and r["key"][0] == "priority_refused"], run.rejections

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


# ---- P152 (D628): workflow templates on the one flow (kept, the owner's word of 22 Dec 2026) -----------------------------------------
REPORT = "Write a short report on this week's support tickets: a summary, the open tickets by owner, and the risks for next week."


@pytest.fixture(scope="module")
def templated(tmp_path_factory):
    """A report brief and a script brief with J2_WORKFLOW_TEMPLATES=1 (realization on). The first build of the first templated file is
    left empty once, so its template's rule fails on the first attempt and the builder is sent back with it."""
    base = tmp_path_factory.mktemp("one-flow-templates")
    with fresh_j2(base, J2_TYPES_DIR=base / "types", J2_REALIZATION="1", J2_WORKFLOW_TEMPLATES="1") as mod:
        mp = pytest.MonkeyPatch()
        spoiled = {}
        real = mod.J2Run._mock_tools

        def once_empty(self, w, cwd, blocks=False):
            reply = real(self, w, cwd, blocks)
            mine = [o for o in w.get("outputs") or [] if (w.get("how") or {}).get("template", "none") != "none"]
            if mine and self.dir not in spoiled and not blocks:
                f = os.path.join(cwd, os.path.basename(mine[0]))
                open(f, "w", encoding="utf-8").close()      # an empty file: the template's min_words rule fails
                spoiled[self.dir] = (w["id"], os.path.basename(mine[0]))
            return reply
        mp.setattr(mod.J2Run, "_mock_tools", once_empty)
        try:
            yield mod, {"report": _run(mod, base, mp, REPORT, 21, ("ticket_report", "Ticket report")),
                        "script": _run(mod, base, mp, BRIEFS["script"], 22, NAMES["script"])}, spoiled
        finally:
            mp.undo()


def test_with_templates_on_each_workflow_gets_a_template_code_runs_its_checks_and_a_failed_rule_goes_back_to_the_builder(templated):
    """P152 (D628) on the one flow: a report and a script brief each get a template on every workflow that writes a file (saved as
    workflow_templates/<wid>.json and named in its how), code runs the file-shape checks of those templates after the build, and a rule
    that fails goes back to the same builder, whose next attempt is told what failed and passes. No page, form or kind of output is read."""
    mod, by, spoiled = templated
    for k, run in by.items():
        assert run.outcome and run.outcome.startswith("Done"), (k, run.outcome)
        writes = [w for w in run.workflows if (w.get("outputs") or []) and not str(w["outputs"][0]).endswith("plan.md")]
        assert writes and all(str((w.get("how") or {}).get("template", "")).startswith(f"{w['id']} template v") for w in writes), \
            (k, [(w["id"], (w.get("how") or {}).get("template")) for w in run.workflows])
        assert all(os.path.isfile(os.path.join(run.dir, "workflow_templates", f"{w['id']}.json")) for w in writes), k
        rec = [json.loads(x) for x in open(os.path.join(run.dir, "receipts.jsonl"), encoding="utf-8")]
        shape = [r for r in rec if r.get("type") == "file-shape"]
        assert {r["atom"].split(".")[0] for r in shape} >= {w["id"] for w in writes}, k
        wid, f = spoiled[run.dir]
        mine = [r for r in shape if r["atom"].startswith(wid + ".")]
        assert [r["pass"] for r in mine][:1] == [False] and mine[-1]["pass"] is True, (k, [(r["attempt"], r["pass"]) for r in mine])
        calls = [json.loads(x) for x in open(os.path.join(run.dir, "calls.jsonl"), encoding="utf-8")]
        again = [c for c in calls if c.get("fn") == wid][1:]
        assert again and mine[0]["check"] in again[0]["prompt"], (k, "the builder's second attempt is told which rule failed")
    assert set(by["script"].goal.get("files") or []) == {"main.py", "test_main.py"}
