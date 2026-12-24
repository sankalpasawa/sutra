"""The real-data dry run (D502, P80): before a real run, its program runs once with --dry-run on the real data, after one yes of the
Requester for the run; the in-process guard refuses every write call; the record is the P49 record, marked; P69's send question reads
its preview, and asks its own yes.

Made-up programs, made-up key files and a stand-in sandbox (it records the settings it is given and runs the command; it enforces
nothing, so the guard is what stops a send here). A local server stands in for slack.com. No network, no model (mock mode)."""
import http.server
import json
import os
import threading
from pathlib import Path

import pytest

from test_engine_patches import FT, inbox_run, j2ft  # noqa: F401  (fixtures used by name)

SRT = """import json, os, subprocess, sys
a = sys.argv[1:]
conf = json.load(open(a[a.index('-s') + 1]))
cmd = a[a.index('-c') + 1]
with open(os.environ.get('FAKE_SRT_LOG') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'srt.jsonl'), 'a') as f:
    f.write(json.dumps({'conf': conf, 'cmd': cmd}) + '\\n')
sys.exit(subprocess.run(cmd, shell=True).returncode)
"""
# Made-up program that reads a made-up key file and an input of its folder, and with --dry-run writes its result and says what it would send.
READER = """import json, os, sys
key = open(os.environ["MADE_UP_KEY_FILE"]).read().strip()
rows = open("members.csv").read().splitlines()
open("digest.json", "w").write(json.dumps({"read": len(rows), "key_seen": bool(key), "dry": "--dry-run" in sys.argv}))
if "--dry-run" not in sys.argv:
    open("sent.txt", "w").write("sent")
"""
SENDER = READER + """if "--dry-run" in sys.argv:
    json.dump({"messages": [{"via": "slack", "to": "#made-up-channel", "text": "SECRET BODY"}]}, open("send_preview.json", "w"))
# chat.postMessage, only without --dry-run
"""
# Made-up program whose --dry-run still tries to post: the guard must refuse it before it leaves.
LEAKY = READER + """import urllib.request
opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": os.environ.get("MADE_UP_PROXY", "")}))
try:
    opener.open(urllib.request.Request("http://slack.com/api/chat.postMessage", data=b'{"text": "made-up"}'), timeout=10)
    print("posted")
except Exception as e:
    print("refused:", getattr(e, "reason", e))
"""


@pytest.fixture
def world(j2ft, inbox_run, tmp_path, monkeypatch):
    """(run, w, folder, srt log): a done workflow W-5 with a planned real run on item 3, its folder holding a made-up input, a made-up
    key file, the stand-in sandbox on."""
    srt = tmp_path / "srt.py"
    srt.write_text(SRT, encoding="utf-8")
    monkeypatch.setattr(j2ft, "planned_options_unknown", lambda out, rr: [])      # D697's --help check has its own tests; these count the dry run's runs
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.setenv("J2_SANDBOX_CMD", f"python3 {srt}")
    folder, keys = tmp_path / "work", tmp_path / "keys"
    folder.mkdir()
    keys.mkdir()
    (folder / "members.csv").write_text("made-up one\nmade-up two\n", encoding="utf-8")
    (keys / "made_up_key").write_text("made-up-key-value\n", encoding="utf-8")
    run = inbox_run
    rr = {"command": ["python3", "pulse.py"], "folder": str(folder), "reads": [], "checks": [3], "hosts": ["api.made-up.example"],
          "secret_files": {"MADE_UP_KEY_FILE": str(keys / "made_up_key")}, "expect": {"created": ["digest.json"], "changed": [], "deleted": []}}
    w = {"id": "W-5", "name": "Run it", "status": "done", "real_run": rr}
    run.workflows = [w]
    return run, w, folder, tmp_path / "srt.jsonl"


def write(run, code):
    with open(os.path.join(run._out_dir(), "pulse.py"), "w", encoding="utf-8") as f:
        f.write(code)


def rows(run, kind=None):
    p = os.path.join(run.dir, "receipts.jsonl")
    got = [json.loads(x) for x in open(p, encoding="utf-8")] if os.path.exists(p) else []
    return [r for r in got if kind is None or r.get("type") == kind]


def answer(run, words):
    run._read_answer(run.paused["handoff"], run.paused["questions"][0], words)


def test_the_read_question_is_asked_once_for_the_run_and_its_answer_is_a_receipt(world, j2ft, monkeypatch):
    run, w, folder, srt = world
    write(run, READER)
    done = []
    monkeypatch.setattr(run, "_goal_done", lambda r: done.append(r))
    assert run._real_data_held(w, {"say": "x"}) is True and not srt.exists(), "nothing runs before the yes"
    asked = run.chat[-1]["text"]
    assert run.paused["kind"] == "read_approval" and "read_approval" in j2ft.AUTO_ASK and "read_approval" in j2ft.DECISION_PAUSES
    assert "api.made-up.example" in asked and "MADE_UP_KEY_FILE" in asked
    assert "made-up-key-value" not in asked and str(folder) not in asked and "Sending, if the program sends, is asked separately" in asked
    answer(run, "Option 1")
    got = rows(run, "read_approval")
    assert [(r["answer"], r["workflows"], r["hosts"], r["secret_files"], r["by"]) for r in got] == [("yes", ["W-5"], ["api.made-up.example"], ["MADE_UP_KEY_FILE"], "requester")]
    assert done == [{"say": "x"}]
    # the yes is reused: the dry run runs now, unasked; a resumed run (a new J2Run on the same folder) reads the same answer
    assert run._read_said(run._read_need(w["real_run"])) == "yes"
    again = j2ft.J2Run(run_dir=run.dir)
    assert again._read_said(again._read_need(w["real_run"])) == "yes"
    # a host or a key file the yes did not name asks again
    assert run._read_said({"hosts": ["api.made-up.example", "api.other.example"], "secret_files": ["MADE_UP_KEY_FILE"]}) is None
    assert run._read_said({"hosts": ["api.made-up.example"], "secret_files": ["OTHER_KEY_FILE"]}) is None


def test_a_no_runs_nothing_on_the_real_data_and_the_items_stay_open(world, monkeypatch):
    run, w, folder, srt = world
    write(run, READER)
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    run._real_data_held(w, {})
    answer(run, "No, not now")
    assert run._real_data_held(w, {}) is True and run._ran_real_run("W-5") and not srt.exists()
    assert run.real_run_why["W-5"] == "the Requester did not approve reading real data" and not (folder / "digest.json").exists()


def test_the_dry_run_reads_the_real_data_with_the_guard_and_writes_only_its_own_copy(world, j2ft, monkeypatch):
    run, w, folder, srt = world
    write(run, READER)
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    run._real_data_held(w, {})
    answer(run, "Yes")
    before = sorted(p.name for p in folder.iterdir())
    assert run._real_data_held(w, {}) is False, "it passed: the real run may go on"
    assert sorted(p.name for p in folder.iterdir()) == before == ["members.csv"], "the real folder is untouched"
    work = Path(run.dir) / "dry_run" / "W-5" / "work"
    assert json.loads((work / "digest.json").read_text()) == {"read": 2, "key_seen": True, "dry": True} and not (work / "sent.txt").exists()
    call = [json.loads(x) for x in srt.read_text().splitlines()][-1]
    assert call["conf"]["network"]["allowedDomains"] == ["api.made-up.example"]
    writes = call["conf"]["filesystem"]["allowWrite"]
    assert writes[:2] == [os.path.realpath(work), os.path.realpath(os.path.join(run.dir, "dry_run", "W-5", "guard"))]
    assert len(writes) == 3 and ".realrun-tmp-" in writes[2]      # P192 (D676): the run's own temp folder
    assert j2ft.DRY_RUN_GUARD in call["conf"]["filesystem"]["allowRead"] and j2ft.DRY_RUN_WRITES in call["conf"]["filesystem"]["allowRead"]
    assert f"PYTHONPATH={j2ft.DRY_RUN_GUARD}" in call["cmd"] and "SUTRA_DRY_RUN_WRITES=" in call["cmd"] and call["cmd"].endswith("--dry-run")
    row = rows(run, "real_data_dry_run")[-1]
    assert row["passed"] is True and row["blocked"] == [] and row["build"] == run._build() and row["command"][-1] == "--dry-run"
    assert row["audit"] == {"3": {"verdict": "PASS", "evidence": "mock: the output was read"}}, "Audit read it, for the items the real run checks"
    rec = j2ft.j2_runout.load(run.dir, row["id"])
    assert rec["dry_run"] is True and rec["main_result"]["path"] == "digest.json" and rec["status"] == "passed"
    assert "made-up-key-value" not in json.dumps(rows(run)) + json.dumps(rec), "the key's value is never written down"
    assert "Dry run on the real data, nothing sent" in run.chat[-1]["text"]
    # once on a build: asked again, it does not run again; a new build runs it again
    n = len(srt.read_text().splitlines())
    assert run._real_data_held(w, {}) is False and len(srt.read_text().splitlines()) == n
    write(run, READER + "# a new build\n")
    assert run._real_data_held(w, {}) is False and len(srt.read_text().splitlines()) == n + 1


def test_a_send_attempt_in_a_dry_run_is_refused_and_goes_back_to_the_build(world, monkeypatch):
    run, w, folder, srt = world
    seen = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append(self.path)
            self.send_response(200)
            self.end_headers()

        def log_message(self, *a):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        write(run, LEAKY)
        w["real_run"]["settings"] = {"MADE_UP_PROXY": f"http://127.0.0.1:{server.server_address[1]}"}
        back = []
        monkeypatch.setattr(run, "_goal_done", lambda r: None)
        monkeypatch.setattr(run, "_real_run_back", lambda w, d: back.append(d) or True)
        run._real_data_held(w, {})
        answer(run, "Yes")
        assert run._real_data_held(w, {}) is True
    finally:
        server.shutdown()
    assert seen == [], "the post never reached the stand-in for slack.com"
    assert back and back[-1].startswith("its dry run tried to send or change something outside Sutra: POST slack.com/api/chat.postMessage (refused")
    row = rows(run, "real_data_dry_run")[-1]
    assert row["passed"] is False and row["blocked"] == [{"host": "slack.com", "method": "POST", "path": "/api/chat.postMessage"}]
    assert not run._ran_real_run("W-5"), "the real run did not run"


def test_a_read_yes_is_never_a_send_yes(world, j2ft, monkeypatch):
    """P69 and P80 ask two questions: after the read yes and a dry run that passed, the program that sends still waits for its own yes."""
    run, w, folder, srt = world
    write(run, SENDER)
    w["real_run"].update(sends=True, hosts=["slack.com", "hooks.slack.com"])
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    run._real_data_held(w, {})
    assert "slack.com" in run.chat[-1]["text"] and "hooks.slack.com" not in run.chat[-1]["text"], "the question names the hosts it reads, never one that only sends"
    answer(run, "Yes, read the real data")
    assert run._real_data_held(w, {}) is False
    row = rows(run, "real_data_dry_run")[-1]
    assert row["preview"] == [{"via": "slack", "to": "#made-up-channel", "count": 1}] and "SECRET BODY" not in json.dumps(row)
    assert getattr(run, "send_answers", {}) == {}, "the read yes wrote no send answer"
    assert run._send_held(w, {}) is True and run.paused["kind"] == "send_approval", "the send question is still asked"
    assert "1 message: 1 to #made-up-channel (slack)" in run.chat[-1]["text"]
    assert not (folder / "sent.txt").exists() and not rows(run, "send_dry_run"), "one dry run: P69 ran none of its own"
    assert [json.loads(x)["cmd"].endswith("--dry-run") for x in srt.read_text().splitlines()] == [True], "the real data was read once"
    assert json.loads(srt.read_text().splitlines()[0])["conf"]["network"]["allowedDomains"] == ["slack.com"], "a host that only sends is never reachable"


def test_through_real_run_next_the_dry_run_comes_first_and_the_real_run_after_it(world, j2ft, monkeypatch):
    run, w, folder, srt = world
    write(run, READER)
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    assert run._real_run_next({}) is True and run.paused["kind"] == "read_approval" and not srt.exists()
    answer(run, "Yes")
    assert run._real_run_next({}) is True
    cmds = [json.loads(x)["cmd"] for x in srt.read_text().splitlines()]
    assert len(cmds) == 2 and cmds[0].endswith("--dry-run") and not cmds[1].endswith("--dry-run"), "the dry run, then the real run"
    assert (folder / "sent.txt").exists() and run._ran_real_run("W-5")
    assert [r["type"] for r in rows(run) if r["type"] in ("real_data_dry_run", "real_run")] == ["real_data_dry_run", "real_run"]


def test_a_program_without_dry_run_goes_back_to_the_build_unasked(world, monkeypatch):
    run, w, folder, srt = world
    write(run, "print('made up')\n")
    back = []
    monkeypatch.setattr(run, "_real_run_back", lambda w, d: back.append(d) or True)
    assert run._real_data_held(w, {}) is True and run.paused is None and not srt.exists()
    assert back == ["W-5's real run reads real data, so its program must take --dry-run: it then reads the real data as usual, sends and "
                    "posts nothing, and writes only in the folder it runs in"]


def test_a_program_that_can_send_and_is_not_python_is_not_run_in_phase_1(world, monkeypatch):
    run, w, folder, srt = world
    with open(os.path.join(run._out_dir(), "pulse.sh"), "w") as f:
        f.write("#!/bin/sh\n# --dry-run\ncurl https://hooks.slack.com/services/made-up\n")
    w["real_run"].update(command=["sh", "pulse.sh"], sends=True)
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    assert run._real_data_held(w, {}) is True and run.paused is None and not srt.exists() and run._ran_real_run("W-5")
    assert "is not Python; a dry run guards only a Python program, so it is not run" in run.real_run_why["W-5"]


def test_with_the_sandbox_off_there_is_no_dry_run_a_reader_runs_as_before_and_a_sender_sends_nothing(world, j2ft, monkeypatch):
    run, w, folder, srt = world
    write(run, READER)
    monkeypatch.setenv("J2_SANDBOX", "0")
    assert run._real_data_held(w, {}) is False and run.paused is None and run.dry_run_skipped == {"W-5": "no dry run can run here: the sandbox is off"}
    write(run, SENDER)
    w["real_run"]["sends"] = True
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    assert run._real_data_held(w, {}) is False and run._send_held(w, {}) is True and run._ran_real_run("W-5")
    assert run.real_run_why["W-5"] == "it sends, and no dry run can run here: the sandbox is off, so nothing was sent"
    assert not (folder / "sent.txt").exists() and not srt.exists()


def test_a_folder_too_large_to_copy_is_not_dry_run(world, j2ft, monkeypatch):
    run, w, folder, srt = world
    write(run, READER)
    monkeypatch.setattr(j2ft, "DRY_RUN_COPY_MAX", 5)
    monkeypatch.setattr(j2ft.copy_for_dry_run, "__defaults__", (5,))
    monkeypatch.setattr(run, "_goal_done", lambda r: None)
    run._real_data_held(w, {})
    answer(run, "Yes")
    assert run._real_data_held(w, {}) is False and not srt.exists()
    assert run.dry_run_skipped["W-5"] == "no dry run can run here: its folder holds more than 0 MB"
    assert not (Path(run.dir) / "dry_run" / "W-5").exists()


# ---- #26: an item shown only on made-up data, and Audit's reading of a dry run ------------------------------------------------
def test_an_item_shown_only_on_made_up_data_stays_open_unless_a_planned_run_reads_the_real_data(world):
    run, w, folder, srt = world
    rows_ = [{"item": i, "pass": True, "verdict": "PASS", "note": f"note {i}"} for i in (1, 2, 3)]
    findings = [{"item": 1, "needs_real_data": True}, {"item": 2, "needs_real_data": False}, {"item": 3, "needs_real_data": True}, "not a row"]
    run._real_data_gate(rows_, findings)
    assert [(r["item"], r["pass"], r["verdict"]) for r in rows_] == [(1, False, "NEEDS_REVISION"), (2, True, "PASS"), (3, True, "PASS")], \
        "item 3 is checked by W-5's real run, so its dry run and its real run decide it"
    assert rows_[0]["note"].startswith("Shown only by a test on made-up data") and "(Audit's own note: note 1)" in rows_[0]["note"]
    again = [{"item": 1, "pass": True, "verdict": "PASS", "note": ""}]
    run._real_data_gate(again, [{"item": 1, "needs_real_data": "true"}])
    assert again[0]["pass"] is True, "code reads the field's own true, never a word"


def test_audit_is_asked_for_needs_real_data_only_for_a_program(world, j2ft, monkeypatch):
    from test_audit_input_cut import folder as put_folder, seen, small
    run = world[0]
    put_folder(run, small(), monkeypatch)
    calls = seen(run, monkeypatch)
    assert run.out.get("test_runner")
    run._audit_doc(run.sites[-1], run.goal["done_when"])
    fmt, task = calls[-1][1], calls[-1][2]
    assert '"needs_real_data": bool' in fmt and j2ft.REAL_DATA_RULE in task
    monkeypatch.setitem(run.out, "test_runner", None)
    run._audit_doc(run.sites[-1], run.goal["done_when"])
    assert "needs_real_data" not in calls[-1][1] and j2ft.REAL_DATA_RULE not in calls[-1][2], "a document's audit is as it was"


def test_audit_reading_a_dry_run_is_told_nothing_was_sent(world, j2ft, monkeypatch):
    run, w, folder, srt = world
    asked = []
    real = run.call
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: asked.append(task) or real(fn, fmt, task, *a, **k))
    res, diff, items = {"output": "read 2 made-up rows"}, {"created": ["digest.json"]}, [run.goal["done_when"][2]]
    run._judge_real_run(w, res, diff, items, {"result": ""}, dry=True)
    run._judge_real_run(w, res, diff, items, {"result": ""})
    assert j2ft.DRY_RUN_JUDGE_LINE in asked[0] and j2ft.DRY_RUN_JUDGE_LINE not in asked[1]
    assert asked[0].index("ITS OUTPUT") < asked[0].index("THIS WAS A REAL-DATA DRY RUN") < asked[0].index("Judge each item")


def test_a_dry_run_leaves_an_item_only_the_send_shows_to_the_real_run_d759(world, j2ft, monkeypatch):
    """D759 (R-100): pulse-slack-27's clean dry runs failed on "no sent-log.json": a dry run never sends, so the real run never came."""
    import json
    run, w, folder, srt = world
    later = j2ft.DRY_RUN_LATER
    fmts = []
    reply = lambda verdict: (lambda fn, fmt, task, *a, **k: fmts.append(fmt) or {"say": "read", "summary": "s", "findings": [
        {"item": run._no(t), "verdict": verdict, "evidence": "read 40 threads; would send 2 DMs"} for t in items]})
    res, diff, items = {"output": "would send 2"}, {"created": ["digest.json"]}, [run.goal["done_when"][2]]
    monkeypatch.setattr(run, "call", reply(later))
    got = run._judge_real_run(w, res, diff, items, {"result": ""}, dry=True)
    assert got[items[0]] == (True, f"{later}: read 40 threads; would send 2 DMs") and f'"{later}"' in fmts[-1]
    assert run._judge_real_run(w, res, diff, items, {"result": ""})[items[0]][0] is False, "the real run never takes it"
    assert f'"{later}"' not in fmts[-1]
    monkeypatch.setattr(run, "call", reply("NEEDS_REVISION"))
    assert run._judge_real_run(w, res, diff, items, {"result": ""}, dry=True)[items[0]][0] is False
    assert later in j2ft.DRY_RUN_JUDGE_LINE and json.dumps(later)


def test_the_builder_is_told_every_script_with_a_real_run_takes_dry_run(j2ft):
    import inspect
    rule = j2ft.SCRIPT_DRY_RUN_RULE
    assert rule.startswith(" A script that has a real run takes --dry-run even when it only reads: it then reads the real data as usual, "
                           "sends, posts and changes nothing in any service, and writes only in the folder it runs in.")
    # P250 (D756): pulse-slack-25's dry run failed on config.json ("config unreadable"): the builder is told where a real run starts
    assert "start in their own folder, not in your build folder" in rule and "from the script's own location" in rule
    assert "Never set it for an item that the output, the folder or a check already shows done with real data.\n" in j2ft.REAL_DATA_RULE
    assert j2ft.REAL_DATA_RULE.endswith("Code then sends the fix back before another run on the real data starts.\n")      # P294 (D813)
    src = inspect.getsource(j2ft.J2Run)
    assert src.index("(SCRIPT_SEND_RULE if runner") < src.index("(SCRIPT_DRY_RUN_RULE if runner"), "after P69's line, only for a script"
