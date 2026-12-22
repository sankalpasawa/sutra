"""D789 (P275, R-126): items that need text worked out from the real data could not be fixed after the real run. Its record is in
run_output/, which no later step can read (the builder's cwd is the product folder); only Audit saw it. The plan judge, a fix's builder
and Adaptation's fix task are now given what the latest real run made, redacted and capped, as Audit reads it. No model."""
import inspect
import json
import os

from test_engine_patches import j2ft  # noqa: F401


def test_a_fix_reads_what_the_latest_real_run_made_redacted_d789(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261221-170000-d789")
    assert run._last_real_run_text() == "", "no real run yet: nothing"
    folder, secret = tmp_path / "product", tmp_path / "keys" / "token"
    folder.mkdir()
    secret.parent.mkdir()
    secret.write_text("xoxb-not-a-real-token-1234\n")
    rr = {"folder": str(folder), "command": ["python3", "pulse.py"], "expect": {"created": ["digest.md"]},
          "secret_files": {"SLACK_TOKEN_FILE": str(secret)}}
    before = j2ft.j2_runout.snapshot(str(folder))
    (folder / "digest.md").write_text("Pulse · 6 need you today\n#cs-team · Jaya · 10,000 candidates held back\n"
                                      "token used: xoxb-not-a-real-token-1234\n")
    extra = j2ft.j2_runout.record(run.dir, "W-9", rr, {"exit": 0, "ran": True}, {}, before,
                                  j2ft.j2_runout.snapshot(str(folder)), "t0", "t1")
    os.makedirs(run.dir, exist_ok=True)
    with open(os.path.join(run.dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps({"type": "real_run", "workflow": "W-9", "exit": 0, **extra}) + "\n")
        f.write(json.dumps({"type": "real_run", "workflow": "W-10", "exit": None}) + "\n")      # it never started: no record, the one before is read
    got = run._last_real_run_text()
    assert "THE LATEST REAL RUN (W-9, exit 0) MADE" in got and "10,000 candidates held back" in got
    assert "xoxb-not-a-real-token-1234" not in got, "the secret files' contents are hidden, as in Audit's copy"

    src = inspect.getsource(j2ft.J2Run)
    assert "self._last_dry_run_text() + self._last_real_run_text(),      # P93 (D562); P255 (D762); P275 (D789)" in src, "the plan judge reads it"
    assert '**({"last_real_run": t.strip()} if (w.get("fixes") or w.get("revises") or w.get("fix_of"))' in src, "a fix's builder too"
    assert "if self.audits and (t := self._last_real_run_text()):      # P275 (D789)" in src, "and Adaptation's fix task"
