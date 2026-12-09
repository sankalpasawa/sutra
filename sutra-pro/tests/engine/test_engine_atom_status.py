"""`j2_schema.atom_status` (vendored, patch P130, D611): a failed atom of a workflow that waits for its next try (queued or held) is still open while the run is live, so the map does not draw the
workflow as a Fault. What ended, failed or used up its attempts is still verify_failed."""
import pytest

from sutra_app.engine import j2_map, j2_schema


def status(atom_status, workflow_status, ended=False, attempts=1):
    wf = None if workflow_status is None else {"status": workflow_status}
    return j2_schema.atom_status({"status": atom_status, "attempts": attempts}, wf, ended)


@pytest.mark.parametrize("workflow, ended, attempts, want", [
    ("registered", False, 1, "open"), ("held", False, 1, "open"), ("running", False, 1, "open"),              # it will try again
    ("registered", True, 1, "verify_failed"), ("held", True, 1, "verify_failed"),                              # the run ended: nothing will
    ("failed", False, 1, "verify_failed"), ("done", False, 1, "verify_failed"), ("unfunded", False, 1, "verify_failed"),
    ("held", False, 3, "verify_failed"), ("registered", False, 3, "verify_failed"), ("running", False, 3, "verify_failed"),      # three tries are final
    (None, False, 1, "verify_failed"),                                                                          # no workflow known: as before
])
def test_a_failed_atom_is_open_only_while_its_workflow_will_try_again(workflow, ended, attempts, want):
    assert status("failed", workflow, ended, attempts) == want


@pytest.mark.parametrize("workflow", ["registered", "held", "running", "failed", "done", None])
def test_an_escalated_atom_is_verify_failed_whatever_its_workflow_does(workflow):
    assert status("escalated", workflow) == "verify_failed"


def test_a_queued_workflow_with_a_failed_try_is_not_a_fault_on_the_map():
    """The box of a workflow reads the status of its atoms (`j2_map._status`): a verify_failed atom is a fault, an open one is running while the run is live."""
    for workflow in ("registered", "held"):
        atom = {"workflow": "W-18", "status": status("failed", workflow)}
        assert j2_map._status([atom], ended=False) == "running"
    failed = {"workflow": "W-18", "status": status("failed", "failed")}
    assert j2_map._status([failed], ended=False) == "fault"
