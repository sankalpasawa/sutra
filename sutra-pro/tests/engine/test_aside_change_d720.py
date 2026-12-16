"""D720 (P219, R-75): a change the Requester asks for during the run. Run 7789 (Lantern Drift): "add difficulty levels" was passed to the
team as words only; the checklist never changed, so nothing had to build it and Audit never checked it. Now Identity's aside reply names the
change, and once the work under way is done the change goes through J2.a like a change asked after the run."""
import pytest
from test_engine_patches import MORNING, j2, make_run  # noqa: F401

from sutra_app.engine import j2 as engine


def aside(run, monkeypatch, reply):
    monkeypatch.setattr(engine, "_ask", lambda *a, **k: reply)
    run._aside_reply("add easy, normal and hard difficulty")


def test_the_aside_reply_keeps_a_change_and_a_question_keeps_none(tmp_path, monkeypatch):
    run = engine.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-134423-7789")
    aside(run, monkeypatch, '{"say": "Thanks, how are you?", "change": null}')
    assert "aside_changes" not in run.__dict__
    aside(run, monkeypatch, '{"say": "It goes on the checklist.", "change": "easy, normal and hard difficulty"}')
    assert run.aside_changes == ["easy, normal and hard difficulty"]
    assert "goes on the checklist" in engine.ASIDE_TASK and '"change": str|null' in engine.ASIDE_FMT


@pytest.fixture
def done_run(make_run):
    run = make_run()
    run.post("user", "A one-page website that lists new files every morning")
    run.request = "A one-page website that lists new files every morning"
    run._apply_output("website")
    run.goal = {"statement": "x", "done_when": list(MORNING), "charter_items": list(MORNING)}
    run.sites = ["<html></html>"]
    return run


def test_at_done_a_kept_change_becomes_a_change_request_not_the_end(done_run):
    done_run.aside_changes = ["easy, normal and hard difficulty"]
    done_run._goal_done({"to_requester": "Ready."})
    assert done_run.turn == "identity" and done_run.handoff.get("kind") == "intake"
    assert done_run.handoff.get("change") == "easy, normal and hard difficulty" and not done_run.done
    assert "aside_changes" not in done_run.__dict__
    assert not [m for m in done_run.chat if m.get("done")]      # not the end; Identity's J2.a reply speaks to the Requester, code writes no line
