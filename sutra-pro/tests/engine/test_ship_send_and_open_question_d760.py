"""D760-D762 (P253-P255), found in run pulse-slack-27 (j2-20261218-095820-0ee9). No model.
D760: "finish as is" ended the run unasked while a send waited on its yes. A plain finish still sends nothing; only an answer that
      asks for the waiting send (Identity's reading says send: true) gets the send question first.
D761: a board request gave Identity a turn after code had asked the send question, and Identity's own question replaced it.
D762: the plan judge and a fix's builder never saw what the real-data dry run created (it is outside the product folder)."""
import inspect
import json

from test_engine_patches import FT, j2ft  # noqa: F401


def test_finishing_as_is_sends_only_when_the_answer_asks_for_the_send_d760(j2ft, tmp_path, monkeypatch):
    assert '"send": true|false|null' in j2ft.DECISION_FMT
    assert 'if decision == "ship" and r.get("send") is True:' in inspect.getsource(j2ft.J2Run._identity_hears_requester)
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-180000-d760")
    asked = []
    monkeypatch.setattr(run, "_real_run_next", lambda r: asked.append(r) or True)      # the send question was asked: the run waits
    run.__dict__["ship_outcome"], run.turn = "Done with open items: shipped as is", "identity"
    run._goal_done({})
    assert asked and run.turn == "identity" and run.__dict__.get("ship_outcome"), "it waits on the send question"
    monkeypatch.setattr(run, "_real_run_next", lambda r: False)      # answered (sent, or declined): the run ends as shipped
    run._goal_done({})
    assert run.outcome == "Done with open items: shipped as is" and run.turn is None and "ship_outcome" not in run.__dict__


def test_no_turn_starts_over_an_open_question_d761(j2ft):
    src = inspect.getsource(j2ft.J2Run)
    assert 'if self.board_asks and self.turn != "identity" and not self.paused:' in src
    assert "if self.relay and not self.paused:" in src


def test_the_judge_and_a_fix_builder_read_the_latest_dry_run_d762(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-180100-d762")
    assert run._last_dry_run_text() == "", "no dry run yet: nothing"
    rows = [{"type": j2ft.DRY_RUN_TYPE, "workflow": "W-15", "id": "r1"}, {"type": j2ft.DRY_RUN_TYPE, "workflow": "W-16", "id": "r2"},
            {"type": j2ft.DRY_RUN_TYPE, "workflow": "W-17"}]      # the last one wrote no record: the one before it is read
    import os
    os.makedirs(run.dir, exist_ok=True)
    with open(os.path.join(run.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
        f.write("".join(json.dumps(x) + "\n" for x in rows))
    monkeypatch.setattr(run, "_created_texts", lambda row, rr: f"--- output/review.md ---\nthread 1797255430 ({row['id']})")
    got = run._last_dry_run_text()
    assert "THE LATEST DRY RUN ON THE REAL DATA (W-16, nothing sent)" in got and "1797255430 (r2)" in got
    src = inspect.getsource(j2ft.J2Run)
    assert '+ self._last_dry_run_text() + self._last_real_run_text(),      # P93 (D562); P255 (D762)' in src, "the plan judge reads it (and, P275, the real run's)"
    assert '**({"last_dry_run": t.strip()} if (w.get("fixes") or w.get("revises") or w.get("fix_of"))' in src, "a fix's builder too"
