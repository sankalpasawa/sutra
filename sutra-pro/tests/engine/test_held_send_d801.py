"""D801 (P284, R-137): a send the team held while it fixed the program is offered again on the final build. Made-up runs, no
network, no model, no program run."""
import os

from test_engine_patches import j2ft  # noqa: F401

SEND = {"command": ["python3", "pulse.py"], "sends": True, "checks": [1]}
DRY = {"command": ["python3", "pulse.py", "--dry-run"], "checks": [1]}


def made(j2ft, tmp_path, monkeypatch, rows, approvals, workflows):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261222-000000-0001")
    os.makedirs(run.dir, exist_ok=True)
    run.workflows = workflows
    calls = []
    monkeypatch.setattr(run, "_build", lambda: "b2")
    monkeypatch.setattr(run, "_out_dir", lambda: str(tmp_path / "out"))
    monkeypatch.setattr(run, "_real_run_row", lambda wid: rows.get(wid))
    monkeypatch.setattr(run, "_receipt_rows", lambda kind: approvals if kind == "send_approval" else [])
    monkeypatch.setattr(j2ft.llm, "real_run_refusal", lambda: None)
    monkeypatch.setattr(run, "_real_data_held", lambda w, r: calls.append(("dry", w["id"])) or False)
    monkeypatch.setattr(run, "_send_held", lambda w, r: calls.append(("ask", w["id"])) or True)
    monkeypatch.setattr(run, "_real_run_once", lambda w: calls.append(("run", w["id"])))
    monkeypatch.setattr(run, "_goal_done", lambda r: calls.append(("end",)))
    return run, calls


def wf(i, rr):
    return {"id": f"W-{i}", "status": "done", "real_run": rr}


def test_a_send_followed_by_dry_runs_only_is_offered_again_on_the_new_build(j2ft, tmp_path, monkeypatch):
    rows = {"W-1": {"ran": True, "exit": 0, "t": "2026-12-21T23:42:00"}, "W-2": {"ran": True, "exit": 0, "t": "2026-12-22T00:20:00"}}
    approvals = [{"workflow": "W-1", "build": "b1", "answer": "yes", "t": "2026-12-21T23:40:00"}]
    run, calls = made(j2ft, tmp_path, monkeypatch, rows, approvals, [wf(1, SEND), wf(2, DRY)])
    assert run._held_send_next({}) is True and calls == [("dry", "W-1"), ("ask", "W-1")]


def test_after_a_yes_on_this_build_it_runs_once_then_never_again(j2ft, tmp_path, monkeypatch):
    rows = {"W-1": {"ran": True, "exit": 0, "t": "2026-12-21T23:42:00"}, "W-2": {"ran": True, "exit": 0, "t": "2026-12-22T00:20:00"}}
    approvals = [{"workflow": "W-1", "build": "b2", "answer": "yes", "t": "2026-12-22T10:00:00"}]
    run, calls = made(j2ft, tmp_path, monkeypatch, rows, approvals, [wf(1, SEND), wf(2, DRY)])
    run._send_held = lambda w, r: calls.append(("ask", w["id"])) or False      # the yes is on this build: no question
    assert run._held_send_next({}) is True and ("run", "W-1") in calls
    assert run._held_send_next({}) is False      # tried on this build
    rows["W-1"]["t"] = "2026-12-22T10:01:00"      # a resumed run reads the row written after the yes
    run.__dict__.pop("held_send_tried")
    assert run._held_send_next({}) is False


def test_nothing_is_offered_without_a_later_dry_run_or_after_a_no(j2ft, tmp_path, monkeypatch):
    rows = {"W-1": {"ran": True, "exit": 0, "t": "2026-12-21T23:42:00"}}
    run, calls = made(j2ft, tmp_path, monkeypatch, rows, [], [wf(1, SEND)])
    assert run._held_send_next({}) is False and calls == []
    rows = {"W-1": {"ran": False, "exit": None, "t": "2026-12-22T10:00:00"}, "W-2": {"ran": True, "exit": 0, "t": "2026-12-22T00:20:00"}}
    run, calls = made(j2ft, tmp_path, monkeypatch, rows, [], [wf(1, SEND), wf(2, DRY)])      # the Requester said no: not run
    assert run._held_send_next({}) is False and calls == []
