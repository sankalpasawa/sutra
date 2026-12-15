"""D648 (P169): the Requester's answer to a real run's send question is a receipt row, so a run that resumed after the app restarted
reads it and does not ask again; it holds for the build it was given on, so a changed build is asked again (R-21)."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401

Q = {"question": "Send them for real now?", "options": ["Yes, send them", "No, don't send"]}
W = {"id": "W-5", "status": "done", "real_run": {"command": ["python3", "pulse.py"], "folder": "/x", "reads": [], "sends": True}}


def _answer(run, monkeypatch, answer):
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    run._send_answer({"send_approval": "W-5", "r": {}}, Q, answer)
    run.send_answers = {}                                         # the app restarted: nothing of it is left in memory


def test_p169_a_yes_is_read_back_after_a_restart_and_the_real_run_is_not_held(inbox_run, monkeypatch):
    _answer(inbox_run, monkeypatch, "Option 1")
    assert inbox_run._send_said("W-5") == "yes"
    assert inbox_run._send_held(W, {}) is False                   # the real run may run: no second question


def test_p169_a_no_is_kept_too(inbox_run, monkeypatch):
    _answer(inbox_run, monkeypatch, "No, don't send")
    assert inbox_run._send_said("W-5") == "no"


def test_p169_a_changed_build_is_asked_again(inbox_run, monkeypatch):
    _answer(inbox_run, monkeypatch, "Option 1")
    monkeypatch.setattr(inbox_run, "_build", lambda: "a later build")
    assert inbox_run._send_said("W-5") is None and inbox_run._send_said("W-9") is None
