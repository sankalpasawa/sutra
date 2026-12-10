"""D628 (P152): a registered workflow gets its template's file-shape checks, and its builder's brief carries the template.

With J2_WORKFLOW_TEMPLATES on, `_register` calls `_attach_template` once the workflow's atoms and `how` are final: the plan row's
template (found by name, as `_place_wf` finds it) is linted again, its paths are matched to the workflow's outputs by normalising,
its rules become `file-shape` checks on the atom that names the file, and the template is saved as `workflow_templates/<wid>.json`
version 1. An output path another workflow's template already covers (a fix, a revision) is checked against that template. With
the switch off nothing is attached and no file is written.

The helpers below (`general_run_with_w1`, `plain_atom`, `fetch_rows`, `other_general_wf`, `looser_with_label`) are shared with the
tests of the check run (Task 5).
"""
import copy
import json
import re
from pathlib import Path

import pytest

from sutra_app.engine import model_choice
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


def general_run_with_w1(j2, dir, *, atoms=1, file_atom=0, path="research.md", template=T1, dropped=(), general=True, file_wf=False):
    """A run on the general path (output folder `pulse_agent`) whose realization plan holds W-1's row, and W-1 as registered."""
    run = j2.J2Run(run_dir=dir)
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
    """`checks`, with each file-shape check's template set to `label`."""
    return [{**c, "template": label} if c.get("type") == "file-shape" else c for c in checks]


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
    assert len(shape) == 10 and {c["template"] for c in shape} == {"W-1 template v1"}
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
    assert {c["template"] for c in fix["atoms"][0]["verification"] if c["type"] == "file-shape"} == {"W-1 template v1"}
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
    assert len(shape) == 9 and {c["template"] for c in shape} == {"W-1 template v2"}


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
    other = {**wf, "id": "W-2", "outputs": ["pulse_agent/x.py"]}
    assert run._brief_template(other) is None


def test_the_helpers_for_the_check_run():
    rows = fetch_rows(W1_TEXT)
    urls = [c["input"]["url"] for c in rows["tools"]["calls"]]
    assert "https://docs.slack.dev/reference/methods/conversations.replies" in urls and all(c["ok"] for c in rows["tools"]["calls"])
    assert not any(u.endswith(("`", ".", "|")) for u in urls)
    checks = [{"type": "file-shape", "template": "W-1 template v1"}, {"type": "file-exists"}]
    assert looser_with_label(checks, "W-1 template v2") == [{"type": "file-shape", "template": "W-1 template v2"}, {"type": "file-exists"}]
