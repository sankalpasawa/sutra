"""D803: a part's "how" rows say which library template a workflow used (its templates.json decision: action, reason, too_few_facts), and a workflow
whose template is its D628 workflow template ("W-6 template v1", kept in the run, not in the library) carries that template's files and checks in
plain words. Every file and rule below is made up."""
import json

from sutra_app.engine import views


def _run(tmp_path):
    (tmp_path / "templates.json").write_text(json.dumps({"decisions": [
        {"workflow": "W-6", "template": "Test Pulse · Research R-1", "version": 2, "kind": "specialised", "action": "extended",
         "reason": "adds field sender_count to Test Pulse · Research R-1@1", "too_few_facts": {"facts": 2, "least": 3}}]}))
    (tmp_path / "workflow_templates").mkdir()
    (tmp_path / "workflow_templates" / "W-6.json").write_text(json.dumps({"workflow": "W-6", "version": 1, "template": {
        "schema": "workflow-template/1", "files": [{"path": "digest.py", "format": "python",
                                                    "rules": [{"rule": "defines", "names": ["main", "read_mail"], "from": "the plan"}]}]}}))
    return str(tmp_path)


def test_a_library_decision_is_shown_by_its_template_action_and_reason(tmp_path):
    decs = views._run_decisions(_run(tmp_path))
    assert views._library_ref(decs[0]) == {"template": "Test Pulse · Research R-1", "version": 2, "kind": "specialised", "action": "extended",
                                           "reason": "adds field sender_count to Test Pulse · Research R-1@1", "too_few_facts": {"facts": 2, "least": 3}}


def test_a_d628_workflow_template_is_read_from_the_run_with_its_checks_in_words(tmp_path):
    got = views._workflow_template(_run(tmp_path), "W-6 template v1")
    assert got["label"] == "W-6 template v1" and got["workflow"] == "W-6" and got["version"] == 1
    f = got["files"][0]
    assert f["path"] == "digest.py" and f["format"] == "python" and f["fields"] == ["main", "read_mail"]
    assert f["checks"] and all(isinstance(c, str) and c for c in f["checks"])


def test_any_other_label_or_no_run_is_no_workflow_template(tmp_path):
    d = _run(tmp_path)
    assert views._workflow_template(d, "Test Pulse · Research R-1 v2") is None
    assert views._workflow_template(d, "W-9 template v1") is None, "the run holds no template for W-9"
    assert views._workflow_template(None, "W-6 template v1") is None
    assert views._run_decisions(None) == [] and views._run_decisions(str(tmp_path / "nothing")) == []
