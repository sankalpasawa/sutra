"""Batch 7: Pulse_slack_4's bugs (run j2-20261204-055653-1e44). Made-up runs and made-up programs: no network, no model, no
real run's files."""
import json
import os

from test_engine_patches import FT, fresh_j2, inbox_run, j2ft  # noqa: F401

PLIST = ('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>com.example.pulse</string>'
         '<key>ProgramArguments</key><array><string>python3</string><string>pulse.py</string><string>run</string>{args}</array>'
         '<key>StartCalendarInterval</key><dict><key>Hour</key><integer>8</integer></dict></dict></plist>\n')


def _write(root, rel, text):
    p = os.path.join(root, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        f.write(text)


# ---- D559 (amends P69's text): a built schedule that sends is asked as a recurring send
def test_d559_a_built_schedule_that_sends_is_asked_as_a_recurring_send(j2ft, inbox_run, tmp_path):
    run, out = inbox_run, inbox_run._out_dir()
    _write(out, "scheduler/com.example.pulse.plist", PLIST.format(args="<string>--send</string>"))
    _write(out, "scheduler/install.py", "print('copies the plist into LaunchAgents')\n")      # no send mark of its own
    assert j2ft.scheduled_sends([out]) == ["scheduler/com.example.pulse.plist"]
    rr = {"command": ["python3", "scheduler/install.py"], "folder": str(tmp_path), "reads": [], "checks": [3]}
    assert j2ft.real_run_send_problems(rr, [out]), "the validator asks for sends: true: the schedule it installs sends"
    w = {"id": "W-12", "status": "done", "real_run": {**rr, "sends": True}}
    run.workflows = [w]
    with open(os.path.join(run.dir, "receipts.jsonl"), "a") as f:
        f.write(json.dumps({"type": "real_data_dry_run", "workflow": "W-12", "build": run._build(), "passed": True,
                            "preview": [{"via": "slack", "to": "#people-ops", "count": 1}]}) + "\n")
    assert run._send_held(w, {}) is True
    asked, q = run.chat[-1]["text"], run.paused["questions"][0]
    assert run.paused["kind"] == "send_approval"
    assert "scheduler/com.example.pulse.plist" in asked and "each time it runs" in asked and "without asking you again" in asked
    assert "from now on" in q["question"] and q["options"][0] == "Yes, send now and on that schedule"
    # a schedule that only dry-runs, or that does not send, is not a recurring send; --sender is not --send
    for args in ("<string>--send</string><string>--dry-run</string>", "<string>--sender</string>", ""):
        _write(out, "scheduler/com.example.pulse.plist", PLIST.format(args=args))
        assert j2ft.scheduled_sends([out]) == [], args
