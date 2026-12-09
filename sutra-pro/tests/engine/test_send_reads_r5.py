"""Review round 5 (D612, patch P135): the send question reads the named document like every host read of a builder's folder. `-k r5_` selects all. Made-up data only; no network, no model."""
import json
import os
from pathlib import Path

from test_engine_patches import FT, j2, j2ft, make_run, mock_mode  # noqa: F401
from test_plan_runs_documents import make_run_ft  # noqa: F401

SECRET = "FAKE-SECRET-DO-NOT-SEND"


def prepared(make_run_ft, monkeypatch, tmp_path):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    monkeypatch.setenv("J2_TEST_SLACK_TARGET", "U0TEST")
    (tmp_path / "secret.txt").write_text(SECRET, encoding="utf-8")
    run = make_run_ft()
    run._apply_output(FT)
    run.run_documents = [{"file": "prd.md", "why": "w"}]
    Path(run._out_dir()).mkdir(parents=True, exist_ok=True)
    run.stages, run.stage_i = [FT, "send_slack_message"], 1
    monkeypatch.setattr(run, "_advance", lambda i: True)
    return run


def sent_texts(run, monkeypatch):
    got = []
    import sutra_app.engine.j2 as module
    original = module.j2_send.send
    monkeypatch.setattr(module.j2_send, "send", lambda kind, file, text, *a, **k: (got.append((file, text)), original(kind, file, text, *a, **k))[1])
    return got


def test_r5_a_send_sends_the_text_of_the_named_document(make_run_ft, monkeypatch, tmp_path):
    run = prepared(make_run_ft, monkeypatch, tmp_path)
    (Path(run._out_dir()) / "prd.md").write_text("# PRD\n\nThe problem.\n", encoding="utf-8")
    got = sent_texts(run, monkeypatch)
    run._deed_stage("send_slack_message")
    assert got == [(f"{FT}/prd.md", "# PRD\n\nThe problem.\n")]


def test_r5_a_send_does_not_take_a_document_that_is_a_link_to_a_private_file(make_run_ft, monkeypatch, tmp_path):
    run = prepared(make_run_ft, monkeypatch, tmp_path)
    (Path(run._out_dir()) / "prd.md").symlink_to(tmp_path / "secret.txt")
    got = sent_texts(run, monkeypatch)
    run._deed_stage("send_slack_message")
    rec = [r for r in map(json.loads, open(os.path.join(run.dir, "receipts.jsonl"), encoding="utf-8")) if r.get("type") == "deed-send-record"][-1]
    assert got == [] and rec.get("refused") and SECRET not in json.dumps(rec)


def test_r5_a_send_does_not_read_a_name_swapped_for_a_link_after_the_source_was_chosen(make_run_ft, monkeypatch, tmp_path):
    """`_deed_stage` chose the file and then read it by name: a survivor that flips the name between the two sent a private file to the target."""
    run = prepared(make_run_ft, monkeypatch, tmp_path)
    doc = Path(run._out_dir()) / "prd.md"
    doc.write_text("# PRD\n\nhonest\n", encoding="utf-8")
    real = run._send_source

    def chosen_then_swapped():
        got = real()
        doc.unlink()
        doc.symlink_to(tmp_path / "secret.txt")
        return got
    monkeypatch.setattr(run, "_send_source", chosen_then_swapped)
    got = sent_texts(run, monkeypatch)
    run._deed_stage("send_slack_message")
    assert got and all(SECRET not in text for _, text in got)
