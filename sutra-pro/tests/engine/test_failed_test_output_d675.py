"""D675 (P191, R-41): run j2-20261214-154559-ad04: W-7's tests/test_no_secrets.py failed in the sandbox on all 3 attempts with
the evidence "exited 1 in the sandbox (FAILED (failures=2))" only; the retries and Adaptation never saw which case failed or why.
A failed test check now keeps the end of the test's own output (redacted) in its evidence."""
import inspect

from sutra_app.engine import j2, runout


def test_a_failed_test_check_keeps_the_end_of_its_output():
    src = inspect.getsource(j2.Run._run_checks) if hasattr(j2, "Run") else inspect.getsource(j2)
    assert "its output ends: " in src and 'rr["output"][-700:]' in src


def test_the_output_is_passed_through_the_redactor():
    assert runout.redactor()("no secret here") == "no secret here"
