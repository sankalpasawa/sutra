"""D628 (P152): a registered workflow gets its template's file-shape checks, and its builder's brief carries the template.

With J2_WORKFLOW_TEMPLATES on, `_register` calls `_attach_template` once the workflow's atoms and `how` are final: the plan row's
template (found by name, as `_place_wf` finds it) is linted again, its paths are matched to the workflow's outputs by normalising,
its rules become `file-shape` checks on the atom that names the file, and the template is saved as `workflow_templates/<wid>.json`
version 1. An output path another workflow's template already covers (a fix, a revision) is checked against that template. With
the switch off nothing is attached and no file is written.

The helpers below (`general_run_with_w1`, `plain_atom`, `fetch_rows`, `other_general_wf`, `looser_with_label`) are shared with the
tests of the check run, further down: code runs the file-shape checks after every attempt with the run's own fetches, re-checks a
templated file another workflow changed (by its sha256), and takes a corrected set of template checks as version n+1 when the rebuilt
template passes the lint.
"""
import copy
import hashlib
import json
import os
import re
from pathlib import Path

import pytest

from sutra_app.engine import file_shape, model_choice
from test_engine_host import j2   # noqa: F401  (j2 is a fixture)

FIX = Path(__file__).parent / "fixtures" / "wf_template"
W1_TEXT = (FIX / "research_w1.md").read_text(encoding="utf-8")
T1 = json.loads((FIX / "template_w1.json").read_text(encoding="utf-8"))
W1 = {"name": "research-service-interfaces", "goal": "R-1 states how the services support Pulse",
      "done_test": "R-1 has the question, the sources and one line on what changes in the plan",
      "approach": "Read the official docs of Google, Slack and Microsoft", "delivers": [],
      "research": {"question": "q", "feeds": "f", "min_sources": 3, "output": "research.md#R-1"}}
RULE = "Write every file so that it meets its template: code checks each rule after every attempt."
URL = re.compile(r"https?://[^\s|)>\]`\"'<]+")


@pytest.fixture
def on(monkeypatch):
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "1")
    return monkeypatch


def plain_atom(aid):
    """An atom with the six ATOM_FIELDS filled, checked only by the file's existence."""
    return {"id": aid, "goal": "research.md holds R-1", "constraints": ["official sources only"], "context": "the Pulse plan",
            "how": {"kind": "AI", "agent": "Builder", "steps": "Write research.md"},
            "expected_output": [{"kind": "text", "target": "R-1", "text": "R-1 answers its question"}],
            "verification": [{"type": "file-exists", "target": "research.md", "text": "research.md exists"}]}


FETCH_TOOLS = {"tools": ["Read", "Write", "WebFetch"], "allow": ["Read", "Write", "WebFetch(domain:*)"]}


def general_run_with_w1(j2, dir, *, atoms=1, file_atom=0, path="research.md", template=T1, dropped=(), general=True, file_wf=False,
                        tools=FETCH_TOOLS):
    """A run on the general path (output folder `pulse_agent`) whose realization plan holds W-1's row, and W-1 as registered. Its
    builders have `tools` (a fetch tool by default; None: builder tools off)."""
    run = j2.J2Run(run_dir=dir)
    run._builder_tools = lambda: tools
    run._out_rel = lambda: "pulse_agent"
    run._general = lambda: general
    run._file_wf = lambda w: file_wf
    t = None
    if template is not None:
        t = copy.deepcopy(template)
        t["files"][0]["path"] = path
    row = {**copy.deepcopy(W1), "template": t}
    run.real = {"plan": {"workflows": [row]}, "templates_dropped": list(dropped)}
    ats = [plain_atom(f"W-1.a{n}") for n in range(1, atoms + 1)]
    if atoms > 1:
        ats[file_atom]["expected_output"] = [{"kind": "file", "target": "research.md", "text": "research.md is written"}]
    wf = {"id": "W-1", "name": row["name"], "outputs": ["pulse_agent/research.md"],
          "how": model_choice.how("analyze", "judge", "r", [], True), "atoms": ats}
    return run, wf, row


def fetch_rows(text):
    """One call_log row whose tool calls fetched (ok) every URL in `text`."""
    urls = list(dict.fromkeys(u.rstrip(".,;:") for u in URL.findall(text)))
    return {"id": 1, "fn": "W-1", "tools": {"calls": [{"n": n, "name": "WebFetch", "input": {"url": u}, "ok": True}
                                                       for n, u in enumerate(urls, 1)]}}


def other_general_wf(run, wid, outputs):
    """Another general-path workflow with no template of its own, registered in the run."""
    w = {"id": wid, "name": f"other-{wid}", "section": wid, "status": "registered", "outputs": list(outputs),
         "how": model_choice.how("analyze", "judge", "r", [], True), "atoms": [plain_atom(f"{wid}.a1")]}
    run.workflows.append(w)
    return w


def looser_with_label(checks, label):
    """`checks`, with each file-shape check's template label (`tpl`) set to `label`."""
    return [{**c, "tpl": label} if c.get("type") == "file-shape" else c for c in checks]


def shape_checks(wf):
    return [c for a in wf["atoms"] for c in a["verification"] if c["type"] == "file-shape"]


def test_off_attaches_nothing(j2, tmp_path, monkeypatch):      # J2_WORKFLOW_TEMPLATES unset
    run, wf, row = general_run_with_w1(j2, tmp_path)
    before = copy.deepcopy(wf)
    run._attach_template(wf, row)
    assert not (Path(run.dir) / "workflow_templates").exists()
    assert all(c["type"] != "file-shape" for a in wf["atoms"] for c in a["verification"])
    assert wf == before and run.chat == []
    assert run._brief_template(wf) is None


def test_on_w1_gets_its_ten_checks_label_and_file(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)            # wf["id"] == "W-1", outputs ["pulse_agent/research.md"]
    run._attach_template(wf, row)
    shape = shape_checks(wf)
    assert len(shape) == 10 and {c["tpl"] for c in shape} == {"W-1 template v1"}
    assert wf["how"]["template"] == "W-1 template v1"
    rec = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    assert rec["version"] == 1 and rec["plan"] == row["name"] and rec["template"]["files"][0]["path"] == "research.md"
    assert rec["workflow"] == "W-1" and rec["sha"] == {}
    assert not any(m.get("warning") for m in run.chat)


def test_checks_go_to_the_atom_that_names_the_file(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path, atoms=2, file_atom=1)   # atom 2's expected_output names research.md
    run._attach_template(wf, row)
    assert [sum(c["type"] == "file-shape" for c in a["verification"]) for a in wf["atoms"]] == [0, 10]


def test_attach_normalises_paths(j2, tmp_path, on):
    for p in ("./research.md", "pulse_agent/research.md", "Research.md"):
        run, wf, row = general_run_with_w1(j2, tmp_path / p.replace("/", "_"), path=p)
        run._attach_template(wf, row)
        assert {c["target"] for a in wf["atoms"] for c in a["verification"] if c["type"] == "file-shape"} == {"research.md"}, p


def test_an_entry_for_a_file_it_does_not_output_is_dropped_with_a_warning(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path, path="other.md")
    run._attach_template(wf, row)
    assert "how" not in wf or wf["how"]["template"] == "none"
    assert any("W-1 has no template" in m.get("text", "") and m.get("warning") for m in run.chat)
    assert not shape_checks(wf)


def test_an_extra_entry_for_a_file_it_does_not_output_is_dropped_and_the_rest_attached(j2, tmp_path, on):
    t = copy.deepcopy(T1)
    t["files"].append({"path": "notes.md", "format": "text", "rules": [{"rule": "min_words", "min": 1, "from": "goal"}]})
    run, wf, row = general_run_with_w1(j2, tmp_path, template=t)
    run._attach_template(wf, row)
    assert len(shape_checks(wf)) == 10 and wf["how"]["template"] == "W-1 template v1"
    assert any(m.get("text") == "W-1 has no template for notes.md: it is not one of its outputs" and m.get("warning") for m in run.chat)
    rec = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    assert [f["path"] for f in rec["template"]["files"]] == ["research.md"]


def test_a_dropped_plan_template_is_a_warning_row(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path, template=None,
                                       dropped=[{"workflow": "research-service-interfaces", "reasons": ["TP1: too strict"]}])
    run._attach_template(wf, row)
    assert any("W-1 has no template: TP1: too strict" in m.get("text", "") for m in run.chat)
    assert not shape_checks(wf) and not (Path(run.dir) / "workflow_templates").exists()


def test_a_row_whose_template_fails_the_lint_gets_no_checks_and_a_warning(j2, tmp_path, on):
    bad = copy.deepcopy(T1)
    bad["files"][0]["rules"] = []                                 # L3: a file with no rule (a change-path row nothing judged)
    run, wf, row = general_run_with_w1(j2, tmp_path, template=bad)
    run._attach_template(wf, row)
    assert not shape_checks(wf) and wf["how"]["template"] == "none"
    assert any(m.get("text", "").startswith("Warning: W-1 has no template: ") and "L3" in m["text"] and m.get("warning")
               for m in run.chat)
    assert not (Path(run.dir) / "workflow_templates").exists()


def test_a_fix_of_a_templated_path_is_checked_against_that_template(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    fix = {**copy.deepcopy(wf), "id": "W-20", "name": "fix-research", "atoms": [plain_atom("W-20.a1")]}
    run._attach_template(fix, {})                                 # no plan row, same output path
    assert sum(c["type"] == "file-shape" for c in fix["atoms"][0]["verification"]) == 10
    assert {c["tpl"] for c in fix["atoms"][0]["verification"] if c["type"] == "file-shape"} == {"W-1 template v1"}
    assert not (Path(run.dir) / "workflow_templates" / "W-20.json").exists()


def test_a_fix_named_after_the_planned_workflow_keeps_the_newest_version(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    loose = copy.deepcopy(row["template"])
    loose["files"][0]["rules"] = loose["files"][0]["rules"][:9]
    run._save_tpl("W-1", 2, loose, row["name"], {})
    fix = {**copy.deepcopy(wf), "id": "W-20", "name": "Fix " + row["name"], "atoms": [plain_atom("W-20.a1")]}
    run._attach_template(fix, {})                                 # found in the plan through _plan_name, but W-1 v2 is newer
    shape = shape_checks(fix)
    assert len(shape) == 9 and {c["tpl"] for c in shape} == {"W-1 template v2"}


def test_the_records_keep_the_highest_version_of_each_path(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._save_tpl("W-1", 1, T1, row["name"], {})
    run._save_tpl("W-3", 2, T1, None, {"research.md": "ab" * 32})
    recs = run._tpl_records()
    assert set(recs) == {"research.md"}
    assert {k: recs["research.md"][k] for k in ("wid", "version", "sha")} == {"wid": "W-3", "version": 2, "sha": "ab" * 32}
    assert recs["research.md"]["entry"] == T1["files"][0]


def test_the_page_path_never_gets_a_template(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path, general=False, file_wf=False)
    run._attach_template(wf, row)
    assert not (Path(run.dir) / "workflow_templates").exists()


def test_the_brief_carries_the_template_only_when_attached(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    assert run._brief_template(wf) is None
    run._attach_template(wf, row)
    b = run._brief_template(wf)
    assert b["label"] == "W-1 template v1" and b["files"][0]["path"] == "research.md"
    assert b["rule"] == RULE and b["unchecked"] == []
    other = {**wf, "id": "W-2", "outputs": ["pulse_agent/x.py"], "atoms": [plain_atom("W-2.a1")]}      # nothing attached to it
    assert run._brief_template(other) is None


def test_the_helpers_for_the_check_run():
    rows = fetch_rows(W1_TEXT)
    urls = [c["input"]["url"] for c in rows["tools"]["calls"]]
    assert "https://docs.slack.dev/reference/methods/conversations.replies" in urls and all(c["ok"] for c in rows["tools"]["calls"])
    assert not any(u.endswith(("`", ".", "|")) for u in urls)
    checks = [{"type": "file-shape", "tpl": "W-1 template v1"}, {"type": "file-exists"}]
    assert looser_with_label(checks, "W-1 template v2") == [{"type": "file-shape", "tpl": "W-1 template v2"}, {"type": "file-exists"}]


def test_a_change_row_with_its_own_template_wins_over_the_record(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    change_row = {**copy.deepcopy(row), "name": "rewrite-research"}      # a change planner's row, not in the plan
    change_row["template"]["files"][0]["rules"].append({"rule": "min_words", "min": 200, "from": "goal"})
    w21 = {**copy.deepcopy(wf), "id": "W-21", "name": "rewrite-research", "atoms": [plain_atom("W-21.a1")]}
    run._attach_template(w21, change_row)
    shape = shape_checks(w21)
    assert len(shape) == 11 and {c["tpl"] for c in shape} == {"W-21 template v1"}
    assert w21["how"]["template"] == "W-21 template v1"
    assert (Path(run.dir) / "workflow_templates" / "W-21.json").exists()
    recs = run._tpl_records()
    assert recs["research.md"]["wid"] == "W-21" and recs["research.md"]["seq"] == 2
    fix = {**copy.deepcopy(wf), "id": "W-22", "name": "Fix " + row["name"], "atoms": [plain_atom("W-22.a1")]}
    run._attach_template(fix, {})                                 # a _plan_name fix takes the newest record (W-21's)
    assert {c["tpl"] for c in shape_checks(fix)} == {"W-21 template v1"} and len(shape_checks(fix)) == 11
    assert not (Path(run.dir) / "workflow_templates" / "W-22.json").exists()


def test_seq_decides_and_versions_of_different_workflows_are_never_compared(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._save_tpl("W-1", 3, T1, row["name"], {})                  # seq 1
    run._save_tpl("W-9", 1, T1, None, {})                         # seq 2: written last, so it wins over W-1's v3
    assert {k: run._tpl_records()["research.md"][k] for k in ("wid", "version", "seq")} == {"wid": "W-9", "version": 1, "seq": 2}


def test_the_brief_of_a_fix_names_the_template_its_checks_come_from(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    fix = {**copy.deepcopy(wf), "id": "W-20", "name": "fix-research", "atoms": [plain_atom("W-20.a1")]}
    run._attach_template(fix, {})
    b = run._brief_template(fix)
    assert b["label"] == "W-1 template v1" and b["unchecked"] == []
    checks = shape_checks(fix)
    assert [(f["path"], f["format"], f["rules"]) for f in b["files"]] == [("research.md", "markdown", [c["rule"] for c in checks])]


def test_an_atom_whose_verification_is_none_takes_the_checks(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    wf["atoms"][0]["verification"] = None
    run._attach_template(wf, row)
    assert len(shape_checks(wf)) == 10


def test_a_workflow_with_no_atoms_gets_a_warning_and_no_template(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    wf["atoms"] = []
    run._attach_template(wf, row)
    assert any(m.get("text") == "Warning: W-1 has no template: it has no work atoms" and m.get("warning") for m in run.chat)
    assert not (Path(run.dir) / "workflow_templates").exists() and wf["how"]["template"] == "none"


def test_a_file_workflow_is_checked_under_artifacts(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path, general=False, file_wf=True)
    wf["outputs"] = ["research.md"]                               # artifact_path: artifacts/research.md
    run._attach_template(wf, row)
    shape = shape_checks(wf)
    assert len(shape) == 10 and {c["target"] for c in shape} == {"artifacts/research.md"}
    rec = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    assert rec["template"]["files"][0]["path"] == "artifacts/research.md"
    assert set(run._tpl_records()) == {"artifacts/research.md"}
    assert run._brief_template(wf)["files"][0]["path"] == "artifacts/research.md"


def test_register_calls_attach_template_for_each_registered_workflow(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261210-100000-aaaa")
    run._apply_output("documents")                                # tools off: the plain documents path, a general path (P146)
    run.request = "Write notes.md about sorting"
    run.goal, run.budget = {"statement": "x", "done_when": ["notes.md explains sorting"]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    seen = []
    run._attach_template = lambda wf, row: seen.append((wf["id"], row.get("name"), len(wf["atoms"])))
    atom = {"id": "a1", "goal": "write notes.md", "context": ["charter"], "constraints": ["only the folder"],
            "how": {"kind": "AI", "agent": "Builder", "steps": "write notes.md"},
            "expected_output": [{"text": "notes.md exists", "kind": "file", "target": "notes.md"}],
            "verification": [{"text": "notes.md exists", "type": "file-exists", "target": "notes.md", "expect": True}]}
    p = {"name": "Write notes.md", "kind": "build", "goal_gap": "x", "outputs": ["notes.md"], "completion_check": "z", "covers": [1],
         "dependencies": [], "parts": ["agent_file"], "atoms": [atom]}
    run.real = None                                               # realization off: never called
    run._register([copy.deepcopy(p)])
    assert seen == []
    run.real = {"plan": {"workflows": []}}
    reg, refused, _ = run._register([{**copy.deepcopy(p), "name": "Write more notes.md"}])
    assert refused == [] and seen == [(reg[0]["id"], "Write more notes.md", 1)]


def test_the_builder_start_puts_the_template_in_the_brief_only_when_attached(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    plain = {**copy.deepcopy(wf), "id": "W-2", "name": "plain", "outputs": ["pulse_agent/x.py"], "atoms": [plain_atom("W-2.a1")]}
    run._attach_template(wf, row)
    run.workflows = [wf, plain]
    brief, _, _ = run._build_start(wf)
    assert brief["template"]["label"] == "W-1 template v1" and len(brief["template"]["files"][0]["rules"]) == 10
    brief, _, _ = run._build_start(plain)
    assert "template" not in brief


# ---- the check run (P152, D628): file-shape checks after every attempt, shared files, v2 after a corrected check
def test_file_shape_runs_in_the_retry_loop_with_the_runs_fetches(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text("TODO\n", encoding="utf-8")
    failed = run._run_checks(wf, 1, "", folder=str(folder))
    assert sum(r["type"] == "file-shape" for r in failed) == 9
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    run.call_log.append({"tools": {"calls": [{"name": "WebFetch", "input": {"url": u}, "ok": True} for u in file_shape.urls_in(W1_TEXT)]}})
    assert [r for r in run._run_checks(wf, 2, "", folder=str(folder)) if r["type"] == "file-shape"] == []


def test_module_run_check_knows_file_shape_but_not_the_fetches(j2, tmp_path):
    (tmp_path / "a.md").write_text("see https://docs.slack.dev/x\n", encoding="utf-8")
    c = {"type": "file-shape", "target": "a.md", "format": "markdown",
         "rule": {"rule": "urls", "domains": ["docs.slack.dev"], "opened_this_run": True, "from": "goal"}}
    assert j2.run_check(c, str(tmp_path), "", False)["pass"] is None


def test_a_shared_templated_file_changed_by_another_workflow_is_checked_again(j2, tmp_path, on):
    run, w1, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(w1, row)
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    run.call_log.append(fetch_rows(W1_TEXT))
    assert not run._run_checks(w1, 1, "", folder=str(folder))               # passes; its sha is stored
    w2 = other_general_wf(run, "W-2", outputs=["pulse_agent/notes.md"])
    (folder / "research.md").write_text("TODO\n", encoding="utf-8")         # W-2 broke W-1's file
    failed = run._run_checks(w2, 1, "", folder=str(folder))
    assert failed and all(r.get("shared") == "W-1 template v1" for r in failed)
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    assert not [r for r in run._run_checks(w2, 2, "", folder=str(folder)) if r.get("shared")]


def test_file_shape_is_never_a_test_check_for_the_model_table(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    assert model_choice.read_check(run._check_signals(wf)) == "judge"


def test_the_validator_accepts_file_shape_only_while_on(j2, tmp_path, monkeypatch):
    atom = {"verification": [{"type": "file-shape", "target": "r.md", "format": "text", "text": "r.md: words",
                              "rule": {"rule": "min_words", "min": 1, "from": "goal"}}]}
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    assert any("file-shape" in p for p in j2.check_problems(atom, "", types=("file-exists",)))
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "1")
    assert not any("file-shape" in p for p in j2.check_problems(atom, "", types=("file-exists",)))


def test_a_corrected_template_check_makes_v2_and_a_bad_one_keeps_v1(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    a = wf["atoms"][0]
    old = copy.deepcopy(a["verification"])
    looser = [dict(c, rule={**c["rule"], "min_rows": 2}) if c.get("rule", {}).get("rule") == "table" else c for c in old]
    run._template_v2(wf, a, old, looser)
    assert {c["tpl"] for c in a["verification"] if c["type"] == "file-shape"} == {"W-1 template v2"}
    assert wf["how"]["template"] == "W-1 template v2"
    assert json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))["version"] == 2
    broken = [dict(c, rule={**c["rule"], "min_rows": -1}) if c.get("rule", {}).get("rule") == "table" else c for c in a["verification"]]
    run._template_v2(wf, a, copy.deepcopy(a["verification"]), broken)
    assert a["verification"] == looser_with_label(looser, "W-1 template v2")      # the faulty edit is not taken


# ---- more of the check run
def test_the_fetched_urls_are_the_ok_webfetches_of_the_call_log(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run.call_log += [{"tools": {"calls": [{"name": "WebFetch", "input": {"url": "HTTPS://Docs.Slack.dev/a/#x"}, "ok": True},
                                          {"name": "WebFetch", "input": {"url": "https://docs.slack.dev/b"}, "ok": False},
                                          {"name": "Read", "input": {"url": "https://docs.slack.dev/c"}, "ok": True},
                                          "not a call", {"name": "WebFetch", "input": None, "ok": True}]}},
                     {"fn": "plan"}, {"tools": None}]
    assert run._fetched_urls() == {"https://docs.slack.dev/a"}


def test_off_runs_no_shared_pass_and_writes_no_hash(j2, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    run, wf, row = general_run_with_w1(j2, tmp_path)
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text("TODO\n", encoding="utf-8")
    run._save_tpl("W-9", 1, T1, None, {"research.md": "ab" * 32})       # a record left on disk: never read while off
    before = (Path(run.dir) / "workflow_templates" / "W-9.json").read_text(encoding="utf-8")
    w2 = other_general_wf(run, "W-2", outputs=["pulse_agent/notes.md"])
    assert not run._run_checks(w2, 1, "", folder=str(folder))
    assert (Path(run.dir) / "workflow_templates" / "W-9.json").read_text(encoding="utf-8") == before


def test_a_record_never_passed_is_not_rechecked_by_another_workflow(j2, tmp_path, on):
    run, w1, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(w1, row)                                         # sha {}: W-1 has not passed yet
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text("TODO\n", encoding="utf-8")       # W-1 is still building it
    w2 = other_general_wf(run, "W-2", outputs=["pulse_agent/notes.md"])
    assert not run._run_checks(w2, 1, "", folder=str(folder))


def test_storing_a_hash_keeps_the_write_order(j2, tmp_path, on):
    run, w1, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(w1, row)                                         # W-1 seq 1
    run._save_tpl("W-9", 1, {**T1, "files": [{**T1["files"][0], "path": "other.md"}]}, None, {})      # seq 2
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    run.call_log.append(fetch_rows(W1_TEXT))
    assert not run._run_checks(w1, 1, "", folder=str(folder))
    rec = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    assert rec["seq"] == 1 and rec["sha"] == {"research.md": hashlib.sha256((folder / "research.md").read_bytes()).hexdigest()}


def test_a_failed_check_stores_no_hash(j2, tmp_path, on):
    run, w1, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(w1, row)
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text("TODO\n", encoding="utf-8")
    assert run._run_checks(w1, 1, "", folder=str(folder))
    assert json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))["sha"] == {}


def test_a_file_workflow_reads_its_file_under_the_run_folder(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path, general=False, file_wf=True)
    wf["outputs"] = ["research.md"]
    run._attach_template(wf, row)
    (Path(run.dir) / "artifacts").mkdir(parents=True, exist_ok=True)
    (Path(run.dir) / "artifacts" / "research.md").write_text(W1_TEXT, encoding="utf-8")
    run.call_log.append(fetch_rows(W1_TEXT))
    one = [c for c in shape_checks(wf) if c["rule"]["rule"] == "table"][:1]
    run._run_checks(wf, 1, W1_TEXT, atoms=[{**wf["atoms"][0], "verification": one}], doc=True)
    assert [r["pass"] for r in run.receipts if r["type"] == "file-shape"] == [True]


def test_a_v2_whose_lint_fails_posts_the_warning(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    a = wf["atoms"][0]
    old = copy.deepcopy(a["verification"])
    fewer = [c for c in old if c["type"] != "file-shape"] + [c for c in old if c["type"] == "file-shape"][:1]     # fields left unchecked: L4
    run._template_v2(wf, a, old, fewer)
    assert a["verification"] == old and wf["how"]["template"] == "W-1 template v1"
    msg = next(m["text"] for m in run.chat if m.get("warning"))
    assert msg.startswith("Warning: W-1 template v1 kept: the corrected checks fail the lint (") and "L4" in msg
    assert json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))["version"] == 1


def test_a_correction_that_leaves_the_template_checks_alone_changes_nothing(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    a = wf["atoms"][0]
    old = copy.deepcopy(a["verification"])
    new = [dict(c, text="research.md is there") if c["type"] == "file-exists" else c for c in old]
    run._template_v2(wf, a, old, new)
    assert a["verification"] == new and wf["how"]["template"] == "W-1 template v1" and run.chat == []
    assert json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))["seq"] == 1


def test_a_v2_keeps_the_other_files_of_the_record_and_its_unchecked(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    rec = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    a = wf["atoms"][0]
    old = copy.deepcopy(a["verification"])
    looser = [dict(c, rule={**c["rule"], "min_rows": 2}) if c.get("rule", {}).get("rule") == "table" else c for c in old]
    run._template_v2(wf, a, old, looser)
    v2 = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    assert v2["seq"] == 2 and v2["plan"] == rec["plan"] and v2["template"]["unchecked"] == rec["template"].get("unchecked", [])
    assert [r for r in v2["template"]["files"][0]["rules"] if r["rule"] == "table"][0]["min_rows"] == 2
    assert run._tpl_records()["research.md"]["version"] == 2


def test_a_rerun_that_names_no_folder_reads_the_output_folder(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)                    # as _adaptation_atom_failed re-runs a corrected check
    run._attach_template(wf, row)
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    run._out_dir = lambda: str(folder)
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    run.call_log.append(fetch_rows(W1_TEXT))
    failed = run._run_checks(wf, 3, "", atoms=[wf["atoms"][0]])
    assert not [r for r in failed if r["type"] == "file-shape"]
    assert sum(r["type"] == "file-shape" and r["pass"] is True for r in wf["atoms"][0]["results"]) == 10


def test_adaptation_check_wrong_on_a_template_check_makes_v2(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)                    # the call site: _adaptation_atom_failed, CHECK_WRONG
    run._apply_output("documents")                                      # the plain documents path: check types, its noun
    run._attach_template(wf, row)
    wf["status"] = "running"
    run.workflows = [wf]
    run.goal, run.budget = {"statement": "x", "done_when": ["R-1 is written"]}, 100
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    a = wf["atoms"][0]
    looser = [dict(c, rule={**c["rule"], "min_rows": 2}) if c.get("rule", {}).get("rule") == "table" else c
              for c in copy.deepcopy(a["verification"])]
    run.call = lambda *x, **k: {"say": "@Coordination the table check was too strict", "verdict": "CHECK_WRONG", "atom": a["id"],
                                "verification": looser}
    run._adaptation_atom_failed({"wid": "W-1", "atoms": [a["id"]], "attempt": 3})
    assert wf["how"]["template"] == "W-1 template v2"
    assert {c["tpl"] for c in a["verification"] if c["type"] == "file-shape"} == {"W-1 template v2"}
    assert [r["min_rows"] for c in a["verification"] if c["type"] == "file-shape" and (r := c["rule"])["rule"] == "table"] == [2]


# ---- fix round 1: blame for a shared failure, the per-atom re-run, the switch off, paths and positions in a v2
def _broke_by_w2(j2, tmp_path):
    """W-1 passed (its hash stored); W-2 and W-3 are registered; W-2's first check run finds research.md broken."""
    run, w1, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(w1, row)
    folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
    run._out_dir = lambda: str(folder)
    (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
    run.call_log.append(fetch_rows(W1_TEXT))
    assert not run._run_checks(w1, 1, "", folder=str(folder))
    w2 = other_general_wf(run, "W-2", outputs=["pulse_agent/notes.md"])
    w3 = other_general_wf(run, "W-3", outputs=["pulse_agent/other.md"])
    (folder / "research.md").write_text("TODO\n", encoding="utf-8")
    failed = run._run_checks(w2, 1, "", folder=str(folder))
    assert failed and all(r.get("shared") == "W-1 template v1" for r in failed)
    return run, w1, w2, w3, folder


def _record(run, wid="W-1"):
    return json.loads((Path(run.dir) / "workflow_templates" / f"{wid}.json").read_text(encoding="utf-8"))


def test_a_shared_failure_is_blamed_on_the_workflow_checked_and_no_other(j2, tmp_path, on):
    run, w1, w2, w3, folder = _broke_by_w2(j2, tmp_path)
    sha = hashlib.sha256((folder / "research.md").read_bytes()).hexdigest()
    assert _record(run)["blamed"] == {"research.md": {"sha": sha, "wid": "W-2"}} and _record(run)["seq"] == 1
    assert not [r for r in run._run_checks(w3, 1, "", folder=str(folder)) if r.get("shared")]      # same bytes: not W-3's
    assert [r for r in run._run_checks(w2, 2, "", folder=str(folder)) if r.get("shared")]          # W-2 still answers for them
    (folder / "research.md").write_text("TODO, but other bytes\n", encoding="utf-8")                  # W-3 wrote these
    assert [r for r in run._run_checks(w3, 2, "", folder=str(folder)) if r.get("shared")]
    assert _record(run)["blamed"]["research.md"]["wid"] == "W-3"
    assert not [r for r in run._run_checks(w2, 3, "", folder=str(folder)) if r.get("shared")]      # now W-3's, not W-2's


def test_a_pass_clears_the_blame(j2, tmp_path, on):
    run, w1, w2, w3, folder = _broke_by_w2(j2, tmp_path)
    (folder / "research.md").write_text(W1_TEXT + "\nOne more line.\n", encoding="utf-8")            # W-2 fixed it (new bytes)
    assert not run._run_checks(w2, 2, "", folder=str(folder))
    rec = _record(run)
    assert "blamed" not in rec and rec["sha"]["research.md"] == hashlib.sha256((folder / "research.md").read_bytes()).hexdigest()


def test_a_per_atom_rerun_keeps_the_shared_failure(j2, tmp_path, on):
    run, w1, w2, w3, folder = _broke_by_w2(j2, tmp_path)
    assert [r for r in run._run_checks(w2, 3, "", atoms=[w2["atoms"][0]], folder=str(folder)) if r.get("shared")]
    assert [r for r in run._run_checks(w2, 3, "", atoms=[w2["atoms"][0]]) if r.get("shared")]      # the re-run after CHECK_WRONG
    assert not [r for r in run._run_checks(w3, 3, "", atoms=[w3["atoms"][0]]) if r.get("shared")]  # no folder: only its own blame
    other = {**plain_atom("W-2.a2")}
    w2["atoms"].append(other)
    assert not [r for r in run._run_checks(w2, 3, "", atoms=[other], folder=str(folder)) if r.get("shared")]      # not its first atom


def test_off_template_v2_returns_new_untouched(j2, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    run, wf, row = general_run_with_w1(j2, tmp_path)
    a = wf["atoms"][0]
    for sent in ([{"type": "file-exists", "target": "research.md", "text": "research.md exists"}], "not a list", None):
        assert run._template_v2(wf, a, a.get("verification"), sent) is sent and a["verification"] is sent


def test_off_check_wrong_stores_the_verification_as_sent(j2, tmp_path, monkeypatch):
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._apply_output("documents")
    wf["status"] = "running"
    run.workflows = [wf]
    run.goal, run.budget = {"statement": "x", "done_when": ["R-1 is written"]}, 100
    a = wf["atoms"][0]
    sent = [{"type": "file-exists", "target": "research.md", "text": "research.md is there", "expect": True}]
    run.call = lambda *x, **k: {"say": "@Coordination the check text was wrong", "verdict": "CHECK_WRONG", "atom": a["id"],
                                "verification": sent}
    run._adaptation_atom_failed({"wid": "W-1", "atoms": [a["id"]], "attempt": 3})
    assert a["verification"] == j2.normalise_checks([{**copy.deepcopy(plain_atom("W-1.a1")), "verification": sent}])[0]["verification"]
    assert not (Path(run.dir) / "workflow_templates").exists()


def test_a_v2_with_no_plan_row_normalises_its_paths_and_refuses_one_outside(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    run.real = {"plan": {"workflows": []}}                                # a change row: no plan row to lint against
    a = wf["atoms"][0]
    old = copy.deepcopy(a["verification"])
    dotted = [dict(c, target="./research.md", rule={**c["rule"], "min_rows": 2}) if c["type"] == "file-shape" else c for c in old]
    run._template_v2(wf, a, old, dotted)
    rec = _record(run)
    assert rec["version"] == 2 and [f["path"] for f in rec["template"]["files"]] == ["research.md"]
    old = copy.deepcopy(a["verification"])
    out = [dict(c, target="../research.md") if c["type"] == "file-shape" else c for c in old]
    run._template_v2(wf, a, old, out)
    assert a["verification"] == old and _record(run)["version"] == 2
    assert any(m.get("warning") and m["text"].startswith("Warning: W-1 template v2 kept: the corrected checks fail the lint (L2")
               for m in run.chat)


def test_a_refused_v2_puts_the_old_checks_back_where_they_were(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    a = wf["atoms"][0]
    exists, shape = a["verification"][0], a["verification"][1:]
    a["verification"] = shape[:5] + [exists] + shape[5:]                  # a non-template check between template checks
    old = copy.deepcopy(a["verification"])
    broken = [dict(c, rule={**c["rule"], "min_rows": -1}) if c.get("rule", {}).get("rule") == "table"
              else dict(c, text="research.md is there") if c["type"] == "file-exists" else c for c in old]
    run._template_v2(wf, a, old, broken)
    assert a["verification"] == old[:5] + [dict(exists, text="research.md is there")] + old[6:]


# ---- final review fixes: the record gate (I2), no fetch tool (I5), waves (I6), proposal writes (I7), M5, M7
RECORDS = Path(__file__).resolve().parents[1] / "library" / "fixtures" / "records"


def _gate_both_modes(name, data):
    """The record gate passes the file: log mode gives no record_warning, strict mode does not raise (RecordRejected on a violation
    or on a file not in the catalogue)."""
    from sutra_app.library import records
    got = records.gate_record(name, data, mode="log")
    assert not isinstance(got, list), got
    records.gate_record(name, data, mode="strict")


def test_i2_workflows_json_with_file_shape_checks_and_the_record_pass_the_gate(j2, tmp_path, on, monkeypatch):
    monkeypatch.setenv("SUTRA_RECORDS", "strict")
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)                                   # writes workflow_templates/W-1.json through save()
    rows = json.loads((RECORDS / "20261118-110800-0c75.workflows.json").read_text(encoding="utf-8"))
    rows[0]["atoms"][0]["verification"] += shape_checks(wf)        # a registered row as J2 writes it, with its template's checks
    run.save("workflows.json", rows)
    saved = json.loads((Path(run.dir) / "workflows.json").read_text(encoding="utf-8"))
    assert all("tpl" in c and "template" not in c for c in shape_checks(wf))
    _gate_both_modes("workflows.json", saved)
    _gate_both_modes("workflow_templates/W-1.json", _record(run))


def test_i2_the_library_maps_a_file_shape_check():
    from sutra_app.library.workflow import check_fields_from_j2
    from sutra_app.library.atom import Check
    from sutra_app.engine import wf_template
    for c in wf_template.compile_checks(T1, "W-1 template v1"):
        made = Check(**check_fields_from_j2(c))
        assert made.template == "file-shape" and made.args == ["research.md"] and made.text == c["text"]
    long_rule = {"rule": "contains_all", "values": ["a fairly long value"] * 40, "from": "goal"}
    (c,) = wf_template.compile_checks({"files": [{"path": "r.md", "format": "text", "rules": [long_rule]}]}, "W-1 template v1")
    assert len(c["text"]) == 300 and Check(**check_fields_from_j2(c)).text == c["text"]


def test_i5_no_fetch_tool_means_opened_this_run_could_not_run(j2, tmp_path, on):
    url_rule = next(r for r in T1["files"][0]["rules"] if r["rule"] == "urls")
    for tools in (None, {"tools": ["Read", "Write"], "allow": ["Read", "Write"]}, {"tools": ["WebFetch"], "allow": ["Read"]}):
        run, wf, row = general_run_with_w1(j2, tmp_path / str(len(str(tools))), tools=tools)
        run._attach_template(wf, row)
        folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
        (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
        run.call_log.append(fetch_rows(W1_TEXT))
        assert run._fetched_urls() is None, tools
        one = [c for c in shape_checks(wf) if c["rule"] == url_rule]
        run._run_checks(wf, 1, "", atoms=[{**wf["atoms"][0], "verification": one}], folder=str(folder))
        assert [r["pass"] for r in run.receipts if r["type"] == "file-shape"] == [None], tools
    run, wf, row = general_run_with_w1(j2, tmp_path / "fetch")
    run.call_log.append(fetch_rows(W1_TEXT))
    assert run._fetched_urls()                                      # a fetch tool: the run's own fetches


def test_i5_a_provider_that_cannot_give_tools_is_no_fetch_tool(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)

    def refuse():
        raise ValueError("no tools here")
    run._builder_tools = refuse
    assert run._fetched_urls() is None


def test_i6_a_wave_has_no_shared_pass(j2, tmp_path, on):
    for flag in ("wave_member", "wave_members"):
        run, w1, row = general_run_with_w1(j2, tmp_path / flag)
        run._attach_template(w1, row)
        folder = Path(run.dir) / "pulse_agent"; folder.mkdir(parents=True, exist_ok=True)
        (folder / "research.md").write_text(W1_TEXT, encoding="utf-8")
        run.call_log.append(fetch_rows(W1_TEXT))
        assert not run._run_checks(w1, 1, "", folder=str(folder))           # passes; its sha is stored
        w2 = other_general_wf(run, "W-2", outputs=["pulse_agent/notes.md"])
        (folder / "research.md").write_text("TODO\n", encoding="utf-8")     # another member broke W-1's file
        setattr(run, flag, True if flag == "wave_member" else [{"id": "W-1"}, {"id": "W-2"}])
        run._run_checks(w2, 1, "", folder=str(folder))
        assert not [r for r in run.receipts if r.get("shared")], flag
        assert "blamed" not in _record(run)
        setattr(run, flag, None)                                         # one at a time again: the shared pass runs
        assert [r for r in run._run_checks(w2, 2, "", folder=str(folder)) if r.get("shared")]


def test_i7_the_proposal_says_writes_are_outputs_while_on(j2, tmp_path, monkeypatch):
    from test_wf_template_realization import GOAL, plan_with
    sentence = "A row's writes are among its outputs, by that file name. "

    def proposal():
        run = j2.J2Run(run_dir=tmp_path / str(os.environ.get("J2_WORKFLOW_TEMPLATES")))
        run.real = {"plan": plan_with(T1, GOAL), "held": {}, "scores": {}, "waiting_on_identity": [], "plan_confidence": 0.9}
        run.real_summary = {}
        assert run.run_documents == []                               # a run without documents
        return run._realization_plan({"why": ""})
    monkeypatch.delenv("J2_WORKFLOW_TEMPLATES", raising=False)
    off = proposal()
    assert sentence not in off and '"writes"' not in off
    monkeypatch.setenv("J2_WORKFLOW_TEMPLATES", "1")
    on_text = proposal()
    assert sentence in on_text and '"writes": ["research.md"]' in on_text


def test_m5_a_file_shape_check_needs_a_file_path_as_its_target(j2, on):
    rule = {"rule": "min_words", "min": 1, "from": "goal"}
    for target in (None, "", "  ", ["r.md"], 3):
        atom = {"verification": [{"type": "file-shape", "target": target, "format": "text", "text": "words", "rule": rule}]}
        assert any("file-shape its target must be a file path" in p for p in j2.check_problems(atom, "", types=("file-exists",))), target
    ok = {"verification": [{"type": "file-shape", "target": "r.md", "format": "text", "text": "words", "rule": rule}]}
    assert not any("file-shape" in p for p in j2.check_problems(ok, "", types=("file-exists",)))


def test_m7_a_fix_checked_only_against_another_template_names_its_label(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    fix = {**copy.deepcopy(wf), "id": "W-20", "name": "fix-research", "atoms": [plain_atom("W-20.a1")],
           "how": model_choice.how("analyze", "judge", "r", [], True)}
    assert fix["how"]["template"] == "none"
    run._attach_template(fix, {})                                   # no plan row: W-1's template checks its file
    assert fix["how"]["template"] == "W-1 template v1"


def test_p196_builders_offered_no_webfetch_make_opened_this_run_could_not_run(j2, tmp_path, on):
    """D683: beta run j2-20261215-071251-66c6 on Windows: the form names WebFetch, but the router gave every builder only the file tools
    (no sandbox fences them there, D604), so "each opened this run" failed W-1 and W-2 for pages no builder could open. It could not run."""
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run.call_log.append({"fn": "W-1", "tools": {"offered": ["Read", "Write", "Edit", "Glob", "Grep"], "calls": []}})
    assert run._fetched_urls() is None
    run.call_log.append({"fn": "W-2", "tools": {"offered": ["Read", "WebFetch"], "calls": [
        {"name": "WebFetch", "input": {"url": "https://docs.slack.dev/a"}, "ok": True}]}})
    assert run._fetched_urls() == {"https://docs.slack.dev/a"}, "a builder that was given WebFetch: the run's own fetches, as before"


# ---- D770 (P261): a row that corrects its template's checks -----------------------------------------------------------------------------

def corrected(run, wf, row, change):
    """The file-shape checks W-1's template gives, as Adaptation sees them on the registered workflow, each passed through `change` (None: left out), on a fresh W-1."""
    from sutra_app.engine import wf_template
    seen = [c2 for c in wf_template.compile_checks(row["template"], "W-9 template v1") if (c2 := change(copy.deepcopy(c))) is not None]
    wf["atoms"][0]["verification"] += seen
    return seen


def test_a_row_that_corrects_its_templates_checks_is_checked_against_the_correction(j2, tmp_path, on):
    """Run j2-20261220-132436-30c4: the page's replacement, with the file names Identity had ruled on, got the first plan's names back as checks, twice, and a right page failed."""
    run, wf, row = general_run_with_w1(j2, tmp_path)

    def change(c):
        if c["rule"]["rule"] == "heading":
            c["rule"]["text"] = "Another heading"
        if "within" in c["rule"]:
            c["rule"]["within"] = "Another heading"
        return c
    seen = corrected(run, wf, row, change)
    assert any(c["rule"].get("text") == "Another heading" for c in seen)
    run._attach_template(wf, row)
    shape = shape_checks(wf)
    assert [c["rule"] for c in shape] == [c["rule"] for c in seen], "the row's rules, once, and none of the plan's"
    assert {c["tpl"] for c in shape} == {"W-1 template v1"} and not any(m.get("warning") for m in run.chat)
    rec = json.loads((Path(run.dir) / "workflow_templates" / "W-1.json").read_text(encoding="utf-8"))
    assert rec["template"]["files"][0]["rules"] == [c["rule"] for c in seen], "what a later fix and the builder's brief read"
    assert [c["type"] for c in wf["atoms"][0]["verification"][:1]] == ["file-exists"], "its other checks stay"


def test_a_correction_that_drops_a_field_changes_nothing_and_says_why(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    corrected(run, wf, row, lambda c: None if c["rule"]["from"] == "done_test" else c)
    run._attach_template(wf, row)
    plan = row["template"]["files"][0]["rules"]
    assert [c["rule"] for c in shape_checks(wf) if c["tpl"] == "W-1 template v1"] == plan
    assert any("own file-shape checks don't replace" in m["text"] and "done_test" in m["text"] for m in run.chat if m.get("warning"))


def test_a_correction_wins_over_the_newest_record_when_the_workflow_is_a_fix_of_a_planned_one(j2, tmp_path, on):
    run, wf, row = general_run_with_w1(j2, tmp_path)
    run._attach_template(wf, row)
    fix = {**copy.deepcopy(wf), "id": "W-5", "name": row["name"] + "-v2", "atoms": [plain_atom("W-5.a1")]}
    run._plan_name = lambda name: row["name"]

    def change(c):
        return {**c, "rule": {**c["rule"], **({"text": "Newer"} if c["rule"]["rule"] == "heading" else {}), **({"within": "Newer"} if "within" in c["rule"] else {})}}
    seen = corrected(run, fix, row, change)
    run._attach_template(fix, {})
    assert [c["rule"] for c in shape_checks(fix)] == [c["rule"] for c in seen] and {c["tpl"] for c in shape_checks(fix)} == {"W-5 template v1"}


@pytest.mark.parametrize("how", ["another kind", "no text", "not an output"])
def test_a_correction_never_swaps_a_rule_for_a_weaker_kind_and_never_loses_a_check(j2, tmp_path, on, how):
    run, wf, row = general_run_with_w1(j2, tmp_path)

    def change(c):
        if how == "another kind":
            return {**c, "rule": {"rule": "min_words", "min": 0, "from": c["rule"]["from"]}}
        if how == "no text":
            return {**c, "format": "binary", "rule": {"rule": "min_bytes", "min": 0, "from": c["rule"]["from"]}}
        return c
    seen = corrected(run, wf, row, change)
    if how == "not an output":
        wf["outputs"] = ["pulse_agent/other.md"]
    run._attach_template(wf, row)
    have = [c["rule"] for c in shape_checks(wf)]
    assert all(c["rule"] in have for c in seen), "the row's own checks stay on the atom"
    if how != "not an output":
        assert all(r in have for r in row["template"]["files"][0]["rules"]), "and so do the plan's"
        assert any("any more" in m["text"] for m in run.chat if m.get("warning"))


def test_a_file_that_turned_out_to_be_no_text_can_be_corrected(j2, tmp_path, on):
    """D771: the plan checked a font as text, which no font passes."""
    run, wf, row = general_run_with_w1(j2, tmp_path)
    seen = corrected(run, wf, row, lambda c: {**c, "format": "binary", "rule": {"rule": "signature", "text": "wOF2", "from": c["rule"]["from"]}})
    run._attach_template(wf, row)
    assert [c["rule"] for c in shape_checks(wf)] == [c["rule"] for c in seen] and {c["format"] for c in shape_checks(wf)} == {"binary"}
