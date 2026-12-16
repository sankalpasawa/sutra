"""D668 (P184, R-37): run j2-20261214-143319-2585 refused "Run entry point and review view" for missing inputs from "Core thread
logic" and "LaunchAgent and installer" for "Thread tracker state", both registered. A late-judged row's inputs gap that names
registered workflows gets them as dependencies."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401

MISSING = {"weakest": "inputs", "missing": ["The readers' specs depend on 'Core thread logic', but that workflow is neither "
                                            "in inputs_from nor ..."]}


def _rows(run):
    run.workflows = [{"id": "W-1", "name": "Core thread logic", "status": "registered", "dependencies": []},
                     {"id": "W-2", "name": "Core thread logic v2 notes", "status": "failed", "dependencies": []},
                     {"id": "W-3", "name": "Thread tracker state", "status": "registered", "dependencies": ["W-9"]}]
    run._plan_name = lambda n: n


def test_a_named_registered_workflow_is_wired(inbox_run):
    _rows(inbox_run)
    w = {"id": "W-6", "name": "Run entry point"}
    got = inbox_run._named_makers(w, {"name": "Run entry point", "inputs_from": []}, MISSING)
    assert [n for n, _ in got] == ["Core thread logic"]


def test_no_loop_and_nothing_already_read(inbox_run):
    _rows(inbox_run)
    sc = {"weakest": "inputs", "missing": ["needs Thread tracker state and Core thread logic"]}
    w = {"id": "W-9", "name": "x"}      # W-3 reads W-9: wiring W-3 into W-9 would be a loop
    got = inbox_run._named_makers(w, {"name": "x", "inputs_from": ["Core thread logic"]}, sc)
    assert got == []
