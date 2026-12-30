"""D574, the engine host's half of the owner's switch "run without the sandbox": the one `system` line a run started that way posts, once, only when it really ran
without the sandbox; and a task's own settings can neither set nor change the sandbox.

The host runs in-process on the live path (a scripted model port; no model is called), with the two names the launcher gives an unfenced run in its environment
(`J2_SANDBOX=0` and `SUTRA_RUN_UNFENCED=1`; tests/engine/test_sandbox_bypass.py proves the launcher gives them exactly then).
"""
import json
import os
import sys

import pytest

from sutra_app.engine import llm
from sutra_app.engine.winsandbox import UNFENCED_ENV, UNFENCED_LINE

from test_engine_host import BREW_LAB, QUIET, Running, j2, jsonl, systems, trace  # noqa: F401  (j2 is a fixture)

LINE = "This run was not fenced (you chose this on this PC)."


def live(monkeypatch) -> None:
    """The live path with a scripted port: not mock, the connector layer's `make_port` replaced."""
    monkeypatch.delenv("STUDIO_MOCK")
    module = type(sys)("sutra_app.connectors.engine_port")
    module.make_port = lambda spec, *, usage_sink=None: llm.ScriptedPort(usage_sink=usage_sink)
    monkeypatch.setitem(sys.modules, "sutra_app.connectors.engine_port", module)


def unfenced_lines(run_dir) -> list[str]:
    return [t for t in systems(run_dir) if "not fenced" in t]


def test_the_line_is_the_words_the_owner_was_promised():
    assert UNFENCED_LINE == LINE


def test_a_run_started_unfenced_says_so_once_in_its_own_feed_and_the_marker_is_taken_out_of_the_environment(j2, make_run_dir, monkeypatch):
    # mutation: `_serve` appends the line twice, or the marker is read with `os.environ.get` instead of `pop` (red)
    live(monkeypatch)
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setenv(UNFENCED_ENV, "1")
    run_dir = make_run_dir(user_text=BREW_LAB, settings=QUIET)
    assert Running(run_dir).wait() == 0
    assert unfenced_lines(run_dir) == [LINE]
    assert [m["text"] for m in jsonl(run_dir / "chat.jsonl") if m.get("who") == "system"].count(LINE) == 1
    assert json.loads((run_dir / "settings.json").read_text())["sandbox"] is False
    assert UNFENCED_ENV not in os.environ, "a program the run starts never sees the marker"


@pytest.mark.parametrize("name, env, files", [
    ("a plain run", {}, {}),
    ("the marker alone: the settings say nothing about the sandbox", {UNFENCED_ENV: "1"}, {}),
    ("J2_SANDBOX=0 alone, as a stray variable would give: nobody said the owner chose it", {"J2_SANDBOX": "0"}, {}),
    ("the marker with the team's own file saying the sandbox is on", {"J2_SANDBOX": "0", UNFENCED_ENV: "1"}, {"dept": {"sandbox": True}}),
    ("a marker that is not exactly 1", {"J2_SANDBOX": "0", UNFENCED_ENV: "yes"}, {}),
])
def test_a_run_that_did_not_run_unfenced_says_nothing(j2, make_run_dir, data_dir, monkeypatch, name, env, files):
    # mutation: `self.unfenced` drops `self.settings.sandbox is False`, or reads the marker as truthy text (red: the third, fourth and fifth rows)
    live(monkeypatch)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    run_dir = make_run_dir(user_text=BREW_LAB, settings=QUIET)
    if "dept" in files:
        (data_dir / "departments" / "web" / "engine.json").write_text(json.dumps(files["dept"]))
    assert Running(run_dir).wait() == 0
    assert unfenced_lines(run_dir) == [], name


def test_a_mock_run_says_nothing_even_with_the_marker(j2, make_run_dir, monkeypatch):
    # mutation: `self.unfenced` drops `and not self.mock` (red)
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setenv(UNFENCED_ENV, "1")
    run_dir = make_run_dir(user_text=BREW_LAB, settings=QUIET)
    assert Running(run_dir, "--mock").wait() == 0
    assert unfenced_lines(run_dir) == []


def test_each_run_says_it_once_and_a_following_run_that_was_not_unfenced_does_not(j2, make_run_dir, monkeypatch):
    live(monkeypatch)
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setenv(UNFENCED_ENV, "1")
    first = make_run_dir(user_text=BREW_LAB, settings=QUIET)
    assert Running(first).wait() == 0
    monkeypatch.delenv("J2_SANDBOX")                # the next process is started by a launcher that did not give the names
    second = make_run_dir(run_id="j2-20261104-100005-7f3a", user_text=BREW_LAB, settings=QUIET)
    assert Running(second).wait() == 0
    assert unfenced_lines(first) == [LINE] and unfenced_lines(second) == []


# ---- a task's own settings cannot set or change the sandbox ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("value", ["0", "1"])
def test_a_task_that_carries_j2_sandbox_is_ignored_for_it_and_the_run_says_so_in_its_trace(j2, make_run_dir, monkeypatch, value):
    # mutation: `_settings_and_env` hands the whole `task.settings` to `layered` again (red: the task turns the sandbox off or forces it on)
    run_dir = make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_SANDBOX": value})
    assert Running(run_dir, "--mock").wait() == 0
    assert json.loads((run_dir / "settings.json").read_text())["sandbox"] is None
    assert "J2_SANDBOX" not in os.environ
    assert trace(run_dir, "task.settings_refused")[0]["data"] == {"keys": ["J2_SANDBOX"]}
    assert unfenced_lines(run_dir) == []


def test_a_task_cannot_turn_the_sandbox_back_on_for_a_run_the_owner_started_unfenced(j2, make_run_dir, monkeypatch):
    live(monkeypatch)
    monkeypatch.setenv("J2_SANDBOX", "0")
    monkeypatch.setenv(UNFENCED_ENV, "1")
    run_dir = make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_SANDBOX": "1"})
    assert Running(run_dir).wait() == 0
    assert json.loads((run_dir / "settings.json").read_text())["sandbox"] is False      # the owner's yes stands; and the line is true
    assert unfenced_lines(run_dir) == [LINE]


def test_a_setting_line_in_the_inbox_carries_decide_for_me_and_nothing_that_could_reach_the_sandbox(tmp_path):
    """The one runtime channel into a live run: the host reads `kind`, `text`, `cmd`, `at`, `decide_for_me` of a setting line and `to` of a user line (the number of the
    question it answers); whatever else such a line holds is not read."""
    # mutation: `InboxLine` gains a `sandbox` field that `_parse` fills from the line (red)
    from dataclasses import fields
    from sutra_app.engine.host.inbox import InboxLine, InboxTailer
    path = tmp_path / "inbox.jsonl"
    path.write_text(json.dumps({"n": 1, "kind": "setting", "decide_for_me": False, "to": 3, "sandbox": False, "J2_SANDBOX": "0", "at": "2026-12-07T10:00:00Z"}) + "\n")
    [line] = InboxTailer(path).read_new()
    assert [f.name for f in fields(InboxLine)] == ["n", "kind", "text", "cmd", "at", "decide_for_me", "to"]
    assert (line.n, line.kind, line.decide_for_me, line.to) == (1, "setting", False, None) and "sandbox" not in vars(line) and "J2_SANDBOX" not in os.environ
