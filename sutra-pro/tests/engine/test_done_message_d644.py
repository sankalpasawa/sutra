"""D644 (P165): the done message says "ready" only when nothing required is open. Runs j2-20261127-052007-b13e,
j2-20261127-082919-8be2 and j2-20261201-061907-2f03 ended "Done with open items: W-n's real run did not pass", and Identity still
told the Requester "Your pulse application is ready." Made-up run; no network, no model."""
import inspect

from test_engine_patches import inbox_run, j2ft, mock_mode  # noqa: F401

FAILED = "W-6's real run did not pass: python3 pulse.py exited 1"


def test_p165_a_failed_real_run_is_never_called_ready(inbox_run, monkeypatch):
    run = inbox_run
    monkeypatch.setattr(run, "_real_run_open", lambda: [FAILED])
    monkeypatch.setattr(run, "_stage_blocked", lambda: [])
    message = run._ready_or_open()
    assert "ready" not in message.lower() and "not finished" in message and FAILED in message, message


def test_p165_with_nothing_open_it_is_the_forms_own_ready(inbox_run, monkeypatch):
    run = inbox_run
    monkeypatch.setattr(run, "_real_run_open", lambda: [])
    monkeypatch.setattr(run, "_stage_blocked", lambda: [])
    monkeypatch.setattr(run, "_open_items", lambda: [])
    assert run._ready_or_open() == ("Your document is ready." if run.doc else run._page_ready())


def test_p165_the_done_message_uses_it(j2ft):
    assert "self._ready_or_open()" in inspect.getsource(j2ft.J2Run._goal_done)
