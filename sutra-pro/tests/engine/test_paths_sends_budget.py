"""Batch 3: paths with spaces and the team's working folder (P68 D487), a real run that sends asks first (P69 D488), a project
step's dollars are checked before every call (P70 D489). Made-up runs, a scripted judge-free path and a made-up program; the replay
keeps only the paths of run j2-20261202-155710-7341, under a made-up home folder, with empty key files. No network, no model."""
import json
import os
from types import SimpleNamespace

import pytest

from sutra_app.engine import llm
from sutra_app.engine.host import loop
from sutra_app.engine.run_budget import BudgetReached
from sutra_app.nodes import host as light_host
from test_engine_patches import FT, fresh_j2, inbox_run, j2ft, say  # noqa: F401
from test_run_budget import start, whole_cost

PROJECT = "/Users/disha/Documents/Sutra Pro/Pulse_slack_3"


# ---- D487 (P68): a path with spaces, and the team's working folder
def test_p68_a_path_with_spaces_is_found_and_the_working_folder_passes_unnamed(j2ft, inbox_run, tmp_path, monkeypatch):
    brief = (f"Project folder:\n{PROJECT}\nMembers: /Users/disha/pulse-inputs/all_departments_members.csv: 75. Token: "
             "/Users/disha/keys/slack_bot_token. Verify which channels\nNotes in '/Users/x/My Docs/plan v2.md'.\n"
             "Folder /Users/x/proj is the project")
    assert j2ft.named_paths(brief) == [PROJECT, "/Users/disha/pulse-inputs/all_departments_members.csv",
                                       "/Users/disha/keys/slack_bot_token", "/Users/x/My Docs/plan v2.md", "/Users/x/proj"]
    inbox_run.request = brief
    goal = {"statement": "x", "done_when": ["y"], "facts": []}
    inbox_run._path_facts(goal)
    assert {"fact": PROJECT, "kind": "path"} in goal["facts"]      # P66's facts take it whole
    home = tmp_path / "home"
    work = home / "Documents" / "Sutra Pro" / "Pulse_slack_3"
    (work / "out").mkdir(parents=True)
    monkeypatch.setenv("HOME", str(home))
    run_dir = str(tmp_path / "run")
    os.makedirs(run_dir)
    rr = lambda f: {"command": ["python3", "x.py"], "folder": f, "reads": []}
    check = lambda f: j2ft.real_run_problems(rr(f), [j2ft.squash("a brief that names no folder")], ["python3"], run_dir)
    assert check(str(work)) and "is not named" in check(str(work))[0]
    monkeypatch.setenv("J2_WORK_FOLDER", str(work))
    assert check(str(work)) == [] and check(str(work / "out")) == []
    monkeypatch.setenv("J2_WORK_FOLDER", str(home))      # a working folder that is the home folder is still refused
    assert any("may not be /, the home folder" in p for p in check(str(home)))
    assert loop.extra_env(None, str(work)) == {"J2_STEP_USD": None, "J2_WORK_FOLDER": str(work)}      # the host passes it
    assert loop.extra_env(None, None)["J2_WORK_FOLDER"] is None


def test_replay_pulse_mains_real_run_passes_with_the_brief_alone(j2ft, tmp_path, monkeypatch):
    """Run j2-20261202-155710-7341: pulse-main's real run, paths only. Its project folder is pulse-slack-3's working folder."""
    home = tmp_path / "Users" / "disha"
    proj, inputs, keys = home / "Documents" / "Sutra Pro" / "Pulse_slack_3", home / "pulse-inputs", home / "keys"
    for d in (proj, inputs, keys):
        d.mkdir(parents=True)
    for f in (inputs / "all_departments_members.csv", keys / "testlify-376719-a88889104fb2.json", keys / "slack_bot_token"):
        f.write_text("")      # no key contents
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("J2_WORK_FOLDER", str(proj))
    brief = (f"Inputs on this Mac - {inputs}/all_departments_members.csv: 75 active employees. - Google service account key: "
             f"{keys}/testlify-376719-a88889104fb2.json (scope https://www.googleapis.com/auth/gmail.readonly). - Slack bot "
             f"token: {keys}/slack_bot_token. Verify which channels")
    rr = {"command": ["python3", "pulse.py", "--first-run", "--install-schedule"], "folder": str(proj), "reads": [str(inputs)],
          "checks": [17, 18], "expect": {"created": ["pulse_state.sqlite", "review_data.json", "runs/*/run.json", "runs/*/digest.txt"],
                                         "changed": [], "deleted": []},
          "settings": {"PULSE_MEMBERS_CSV": f"{inputs}/all_departments_members.csv"},
          "secret_files": {"PULSE_GOOGLE_KEY_FILE": f"{keys}/testlify-376719-a88889104fb2.json",
                           "PULSE_SLACK_TOKEN_FILE": f"{keys}/slack_bot_token"}}
    run_dir = str(tmp_path / "run")
    os.makedirs(run_dir)
    src = [j2ft.squash(brief)]
    assert (j2ft.real_run_problems(rr, src, ["python3"], run_dir) + j2ft.real_run_env_problems(rr, src, run_dir)
            + j2ft.real_run_expect_problems(rr)) == []


# ---- D488 (P69): a real run that sends asks first
PROGRAM = '''import json, sys
# posts with chat.postMessage
if "--dry-run" in sys.argv:
    json.dump({"messages": [{"via": "slack", "to": "#people-ops", "text": "SECRET BODY"}, {"via": "slack", "to": "#people-ops"},
                            {"via": "email", "to": "kaivan@example.com"}]}, open("send_preview.json", "w"))
else:
    open("sent.txt", "w").write("sent")
'''


def test_p69_a_real_run_that_sends_runs_dry_then_only_after_a_yes(j2ft, inbox_run, tmp_path, monkeypatch):
    run, folder = inbox_run, tmp_path / "work"
    folder.mkdir()
    with open(os.path.join(run._out_dir(), "pulse.py"), "w") as f:
        f.write(PROGRAM)
    rr = {"command": ["python3", "pulse.py"], "folder": str(folder), "reads": [], "checks": [3]}
    out = [run._out_dir()]
    # the validator: a program that posts says so
    assert "says sends: false" in j2ft.real_run_send_problems(rr, out)[0]
    assert j2ft.real_run_send_problems({**rr, "sends": True}, out) == []
    assert j2ft.real_run_send_problems({**rr, "command": ["python3", "pulse.py", "--dry-run"]}, out) == []
    assert j2ft.real_run_send_problems({**rr, "sends": "yes"}, out) == ["real_run sends must be true or false"]
    assert "slack.com" in j2ft.real_run_send_problems({**rr, "hosts": ["slack.com"]}, [str(tmp_path / "none")])[0]
    # at run time (amended in D502, P80): P69 runs no dry run of its own. Its question reads what the one real-data dry run of this build
    # said would go out (_real_data_held runs it just before, test_real_data_dry_run.py); with none, nothing is sent
    done, back = [], []
    monkeypatch.setattr(run, "_goal_done", lambda r: done.append(r))
    monkeypatch.setattr(run, "_real_run_back", lambda w, d: back.append(d) or True)
    preview = [{"via": "slack", "to": "#people-ops", "count": 2}, {"via": "email", "to": "kaivan@example.com", "count": 1}]

    def dry_row(wid, passed=True, build=None):
        with open(os.path.join(run.dir, "receipts.jsonl"), "a") as f:
            f.write(json.dumps({"type": "real_data_dry_run", "workflow": wid, "build": build or run._build(), "passed": passed,
                                "preview": preview}) + "\n")
    w0, w3 = ({"id": x, "status": "done", "real_run": {**rr, "sends": True}} for x in ("W-4", "W-3"))
    w, w2 = ({"id": x, "status": "done", "real_run": {**rr, "sends": True}} for x in ("W-5", "W-6"))
    run.workflows = [w0, w3, w, w2]      # a row counts for the workflows of this stage (_real_rows)
    assert run._send_held(w0, {}) is True and run._ran_real_run("W-4") and not (folder / "sent.txt").exists()
    assert run.real_run_why["W-4"] == "it sends, and no dry run passed on this build, so nothing was sent"
    dry_row("W-3", build="an older build")
    assert run._send_held(w3, {}) is True and run._ran_real_run("W-3"), "a dry run of another build says nothing of this one"
    dry_row("W-5")
    assert run._send_held(w, {"say": "ok"}) is True
    assert not (folder / "send_preview.json").exists() and not (folder / "sent.txt").exists(), "P69 ran nothing itself"
    asked = run.chat[-1]["text"]
    assert run.paused["kind"] == "send_approval" and "3 messages: 2 to #people-ops (slack); 1 to kaivan@example.com (email)" in asked
    assert "SECRET BODY" not in asked and "send_approval" in j2ft.AUTO_ASK
    rows = [json.loads(x) for x in open(os.path.join(run.dir, "receipts.jsonl"))]
    assert not [r for r in rows if r["type"] == "send_dry_run"], "no second dry run: the real data is read once before the question"
    h, q = run.paused["handoff"], run.paused["questions"][0]
    run._send_answer(h, q, "Option 1")
    assert done[-1] == {"say": "ok"} and run._send_held(w, {}) is False      # yes: the command runs as planned, once (_real_run_once)
    # a no: it never runs and its items stay open
    dry_row("W-6")
    run._send_held(w2, {})
    run._send_answer(run.paused["handoff"], run.paused["questions"][0], "Not now")
    assert run._send_held(w2, {}) is True and run._ran_real_run("W-6") and not (folder / "sent.txt").exists()
    # a built config that turns sending on goes back to the build; a read-only real run asks nothing here
    with open(os.path.join(run._out_dir(), "config.json"), "w") as f:
        f.write('{"send_digest": true}')
    assert run._send_held({"id": "W-7", "status": "done", "real_run": {**rr, "sends": True}}, {}) is True and "send_digest" in back[-1]
    os.remove(os.path.join(run._out_dir(), "config.json"))
    os.remove(os.path.join(run._out_dir(), "pulse.py"))
    assert run._send_held({"id": "W-8", "status": "done", "real_run": rr}, {}) is False


# ---- D489 (P70, amends D424): a project step's dollars are checked before every call, its credits stay its slice
@pytest.fixture
def mock_mode(llm_reset):
    llm_reset.configure(mock=True)


def calls_of(monkeypatch):
    seen = []
    real = llm._active_port

    def port():
        p = real()
        if not getattr(p, "_seen", False):
            inner = p.complete

            def complete(req, on_progress=None):
                seen.append(llm._BUDGET is not None)
                return inner(req, on_progress)
            p.complete, p._seen = complete, True
        return p
    monkeypatch.setattr(llm, "_active_port", port)
    return seen


@pytest.mark.parametrize("share", [0.05, 0.3, 0.6, 0.9])
def test_d489_a_step_stops_at_its_dollars_before_the_call_and_keeps_its_credit_slice(tmp_path, monkeypatch, mock_mode, share):
    node = SimpleNamespace(caps=SimpleNamespace(usd=0.25))
    assert loop.extra_env(node, None)["J2_STEP_USD"] == "0.25"      # the host passes the step's dollars (D381) to J2
    assert loop.Host._node_meter(SimpleNamespace(task=SimpleNamespace(node=SimpleNamespace(
        caps=SimpleNamespace(calls=60, usd=0.25, wall_s=1800))))).max_usd is None      # one check for dollars: P51's gate
    limit = round(whole_cost(tmp_path) * share, 4)
    seen = calls_of(monkeypatch)
    with fresh_j2(tmp_path / "step", J2_STEP_USD=str(limit), J2_BUDGET="100000", J2_BUDGET_CAP="100000") as j2:
        assert (j2.USD_BUDGET, j2.STEP_USD, j2.BUDGET) == (None, limit, 100000)      # credits stay the slice: no dollar mode
        run = start(j2, tmp_path)
        assert run.paused and run.paused["handoff"].get("budget_stop"), run.outcome      # the raise-or-stop question
        # the gate holds what a call of its kind cost at most so far (run_budget._need), so a call dearer than every earlier one of its
        # kind may end past the limit by less than its own cost: the bound test_run_budget's stop test already uses (D795 review F2: the
        # shorter offline run reaches the 90% stop on such a call, 0.0002 over)
        assert all(seen) and run.usd_used <= limit + max(run.usd._dearest.values(), default=0.0), (seen, run.usd_used, limit)      # one call, at most the dearest counted
        n = len(seen)
        say(run, "hmm, what happened?")      # no amount and no stop: asked again, with no call
        assert len(seen) == n and run.paused["handoff"].get("budget_stop")
    with fresh_j2(tmp_path / "credits", J2_STEP_USD="10000", J2_BUDGET="1", J2_BUDGET_CAP="1") as j2:
        run = start(j2, tmp_path, name="j2-20261130-100002-7f3b")      # D662 (P181, amends D489): the slice is the start; credits follow the dollars left
        assert run.budget > 1 and any(r.get("code") for r in run.raises), run.outcome


def test_d489_the_reviewer_step_passes_the_same_gate_before_its_call(tmp_path):
    called = []

    class Port:
        def complete(self, req, on_progress=None):
            called.append(req)
            raise AssertionError("no call past the step's dollars")
    task = SimpleNamespace(run_id="j2-20261203-090000-0001", dept_id="web", task_id="tsk_" + "a" * 12, connector="stub",
                           node=SimpleNamespace(id="nd_" + "a" * 12, slots=False, caps=SimpleNamespace(usd=0.0001)))
    with pytest.raises(BudgetReached):
        light_host._ask(task, "review this " * 400, lambda spec, usage_sink=None: Port(), False, llm.NodeMeter(max_calls=5),
                        None, SimpleNamespace(data_dir=str(tmp_path)), None)
    assert called == []
