"""D703 (P210, improvement 6): a folder build whose checks fail in the same way (the same checks, the same evidence) on two attempts in a row
goes to Adaptation without a third attempt: a third identical try costs a builder call and most likely fails the same way."""
from test_engine_patches import FT, inbox_run, j2ft  # noqa: F401  (fixtures used by name)
from test_pulse_blockers import built


def test_two_attempts_that_fail_alike_stop_before_a_third(j2ft, tmp_path, monkeypatch):
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": False, "blocked_reason": None}, write=False)
    assert len(calls) == 2 < j2ft.MAX_CHECK_ATTEMPTS
    said = [m["text"] for m in run.chat if "failed the same checks in the same way" in str(m.get("text"))]
    assert said == ["W-1 failed the same checks in the same way on attempts 1 and 2. Another try would most likely do the same, so it goes to "
                    "Adaptation now instead."]


def test_a_blocked_builder_still_uses_its_attempts(j2ft, tmp_path, monkeypatch):
    """P155 (D632) is unchanged: a builder that says it is blocked is sent back with its failing checks until its last attempt."""
    run, w, dep, calls = built(j2ft, tmp_path, monkeypatch, {"blocked": True, "blocked_reason": "no access"}, write=False)
    assert len(calls) == j2ft.MAX_CHECK_ATTEMPTS
