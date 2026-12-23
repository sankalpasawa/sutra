"""P290 (D807): wf_templates_run, Adaptation's one template call per batch, the pick the router takes, and the passed record at the
run's end. A small fake run stands in for J2Run; every business, fact and field is made up."""
import json

import pytest

from sutra_app.engine import j2_template_lib as L
from sutra_app.engine import wf_templates_run as R

from test_template_choice_d807 import MENU, MENU_REWORDED, _made, _maker, _sec_ctx, _sec_need


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))
    monkeypatch.setenv("J2_TEMPLATE_CHOICE", "1")


class FakeRun:
    """What wf_templates_run reads of a J2Run: its folder, the AI call, chat lines, the target and need of a workflow."""

    def __init__(self, path, reply=None, fail=False, site="Test Leaf Cafe", targets=None):
        self.dir, self.calls, self.lines, self.site = str(path), [], [], site
        self.reply, self.fail, self.targets = reply, fail, targets or {}
        self.template_mocks = {}
        self.tpl_lib = True      # the Template library switch of the run

    def call(self, role, fmt, task, mock, max_tokens=0):
        self.calls.append({"role": role, "task": task, "max_tokens": max_tokens})
        if self.fail:
            raise RuntimeError("test provider down")
        return self.reply if self.reply is not None else json.loads(mock())

    def post(self, who, text, **kw):
        self.lines.append((who, text, kw))

    def save(self, rel, obj):
        p = f"{self.dir}/{rel}"
        with open(p, "w", encoding="utf-8") as f:
            json.dump(obj, f)

    def _template_target(self, w):
        return self.targets.get(w["id"], ("website", "Section"))

    def _template_need(self, w, kind, sec):
        return L.make_need(kind, sec, "cafe", w.get("facts") or MENU_REWORDED, self.site, [], workflow=w["id"], atom=f"{w['id']}.a1")


def _wf(wid, name="Menu", **k):
    return {"id": wid, "name": name, "purpose": f"the {name.lower()} part", "role": "developer", **k}


def test_one_call_for_the_batch_names_a_template_for_each_workflow_and_the_router_takes_it(tmp_path):
    _made("Test Leaf menu", ["items"])
    run = FakeRun(tmp_path, reply={"say": "x", "workflows": [
        {"id": "W-12", "action": "reuse", "template": "Test Leaf menu@1", "add": None, "reason": "the same cafe menu"},
        {"id": "W-13", "action": "create", "template": None, "add": None, "reason": "no visit section yet"}]})
    R.choose(run, [_wf("W-12"), _wf("W-13", "Visit")])
    assert len(run.calls) == 1 and run.calls[0]["role"] == "adaptation" and run.calls[0]["max_tokens"] == 3000
    assert '"template": "Test Leaf menu@1"' in run.calls[0]["task"]
    rec = R.record(run, "W-12")
    assert rec["cards"] == ["Test Leaf menu@1"] and rec["pick"]["by"] == "adaptation" and isinstance(rec["call"]["seconds"], float)
    choice = R.pick(run, _wf("W-12"))
    t, dec = L.route(_sec_need(MENU_REWORDED), _sec_ctx(), ask=_maker("never", []), choice=choice)
    assert (dec["action"], dec["rule"], t.name, dec["chosen_by"]) == ("reused", "p", "Test Leaf menu", "adaptation")
    assert run.lines[-1][1] == "Templates for the new workflows. W-12: reuse Test Leaf menu@1. W-13: create."


def test_with_no_card_for_any_workflow_there_is_no_call_and_code_records_a_create(tmp_path):
    _made("Test Thread grid", ["items"], site="Test Thread Store")      # another business: never a card
    run = FakeRun(tmp_path)
    R.choose(run, [_wf("W-2")])
    assert run.calls == []
    pick = R.pick(run, _wf("W-2"))
    assert pick["by"] == "code" and pick["action"] == "create"
    _, dec = L.route(_sec_need(MENU_REWORDED, wid="W-2"), _sec_ctx(wid="W-2"), ask=_maker("Test Leaf menu", ["items"]), choice=pick)
    assert dec["chosen_by"] == "code" and dec["reason"].startswith("Code chose to create: the library has no website Section template")


def test_a_workflow_the_reply_leaves_out_gets_no_pick_and_the_router_decides_as_before(tmp_path):
    _made("Test Leaf menu", ["items"])
    run = FakeRun(tmp_path)      # the default mock reply names no workflow
    R.choose(run, [_wf("W-12")])
    assert len(run.calls) == 1 and R.record(run, "W-12") is None and R.pick(run, _wf("W-12")) is None


def test_a_workflow_with_no_template_target_is_not_shown(tmp_path):
    run = FakeRun(tmp_path, targets={"W-3": (None, None)})
    R.choose(run, [_wf("W-3", "Write the PRD")])
    assert run.calls == [] and R.record(run, "W-3") is None


def test_a_failed_call_is_a_warning_and_the_run_goes_on(tmp_path):
    _made("Test Leaf menu", ["items"])
    run = FakeRun(tmp_path, fail=True)
    R.choose(run, [_wf("W-12")])
    assert run.lines[-1][2] == {"warning": True} and "choosing templates failed" in run.lines[-1][1]
    assert R.pick(run, _wf("W-12")) is None


def test_off_nothing_is_asked_or_read(tmp_path, monkeypatch):
    monkeypatch.delenv("J2_TEMPLATE_CHOICE")
    _made("Test Leaf menu", ["items"])
    run = FakeRun(tmp_path)
    R.choose(run, [_wf("W-12")])
    assert run.calls == [] and R.pick(run, _wf("W-12")) is None


def test_settle_run_marks_each_use_by_its_workflows_final_status(tmp_path):
    t = _made("Test Leaf menu", ["items"], run="test-run-2", wid="W-12")
    v = _made("Test Leaf visit", ["hours"], run="test-run-2", wid="W-13", facts=["The visit part shows the test hours"])
    (tmp_path / "templates.json").write_text(json.dumps({"decisions": [
        {"workflow": "W-12", "artifact": "website", "section": "Section", "kind": "specialised", "template": t.name, "version": 1},
        {"workflow": "W-13", "artifact": "website", "section": "Section", "kind": "specialised", "template": v.name, "version": 1},
        {"workflow": "W-14", "artifact": "website", "section": "Section", "kind": "generic", "template": "x", "version": 1}]}))
    (tmp_path / "workflows.json").write_text(json.dumps([{"id": "W-12", "status": "done"}, {"id": "W-13", "status": "failed"},
                                                         {"id": "W-14", "status": "done"}]))
    assert R.settle_run(str(tmp_path), "test-run-2") == 2
    menu = L.load("website", "section", L.slug(t.name), 1)[1]["used_by"]
    visit = L.load("website", "section", L.slug(v.name), 1)[1]["used_by"]
    assert [u.get("passed") for u in menu] == [True] and [u.get("passed") for u in visit] == [False]


def test_with_the_template_library_off_nothing_is_asked_written_or_read(tmp_path):
    """The choice depends on the Template library switch: J2_TEMPLATE_CHOICE=1 alone does nothing."""
    _made("Test Leaf menu", ["items"])
    run = FakeRun(tmp_path, reply={"workflows": [{"id": "W-12", "action": "reuse", "template": "Test Leaf menu@1", "reason": "x"}]})
    run.tpl_lib = False
    R.choose(run, [_wf("W-12")])
    assert run.calls == [] and run.lines == [] and not (tmp_path / "template_choice").exists()
    (tmp_path / "template_choice").mkdir()      # even a record left from before is not read
    (tmp_path / "template_choice" / "W-12.json").write_text(json.dumps({"pick": {"action": "reuse"}}))
    assert R.pick(run, _wf("W-12")) is None


def test_the_engine_gives_no_template_target_while_the_library_is_off():
    """J2Run._template_target, the engine's side: no target, so no card and no call, even with the artifact schema on."""
    from types import SimpleNamespace
    from sutra_app.engine.j2 import J2Run
    run = SimpleNamespace(schemas=True, tpl_lib=False, _file_wf=lambda w: False)
    assert J2Run._template_target(run, _wf("W-12")) == (None, None)
