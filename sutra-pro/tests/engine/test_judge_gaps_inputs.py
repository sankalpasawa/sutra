"""The plan judge's findings after the gate, bugs B6 and B7 of the Pulse runs (P62, D480), and the judge's rejections (P63, D481;
P64, D482). B6: a workflow the judge passed at 0.85 with K30 failed; K30 reached no event, audit or workflow. B7: a fix judged
late listed none of the files its done-test runs. Run j2-20261202-155710-7341: real-run 0.70, then real-run-prep and real-run
0.62, every time weakest on inputs, and nothing stopped it. Made-up data, a scripted judge; no network, no model."""
import json

from test_audit_input_cut import folder, small
from test_engine_patches import Agents, digest_row, inbox_run, j2ft, mock_mode, planned, sort_run  # noqa: F401
from test_plan_assumptions_audit import audited

K30 = "K30: nothing checks that the link carries that row's own mailbox and thread id"
MISSING = "The done-test runs config.json, which no workflow makes"
PRODUCER = {**digest_row(id="make_config", name="make_config", outputs=["config.json"], goal_gap="no config.json", covers=[]),
            "atoms": [{**digest_row()["atoms"][0], "goal": "write config.json",
                       "expected_output": [{"text": "config.json exists", "kind": "file", "target": "config.json"}],
                       "verification": [{"text": "config.json exists", "type": "file-exists", "target": "config.json", "expect": True}]}]}


def test_p62_a_gap_the_judge_named_in_a_passed_workflow_is_said_kept_and_read_by_audit(j2ft, sort_run, monkeypatch):
    run = sort_run[0]()
    scores = {"Build slack_sender.py": {"score": 0.85, "weakest": "done_test", "missing": [K30], "failed": ["K30"]},
              "Build pulse.py": {"score": 0.95, "weakest": None, "missing": [], "failed": []},
              "Build gmail_reader.py": {"score": 0.62, "weakest": "inputs", "missing": ["below the gate: not a known gap"]}}
    plan = {"stages": [{"id": "build"}], "workflows": [planned(n, delivers=[1]) for n in scores]}
    r = {"plan": plan, "scores": scores, "calls": 0, "seconds": 0, "rounds": [{}], "plan_confidence": 0.62, "plan_faults": [],
         "waiting_on_identity": [], "not_ready": [], "held": []}
    monkeypatch.setattr(j2ft.j2_realization, "plan_goal", lambda *a, **k: r)
    monkeypatch.setattr(j2ft.j2_realization, "report", lambda r: "")
    monkeypatch.setattr(run, "_real_note", lambda: "")      # the folder type FT is not in types.json: the planner's rules are not under test
    run._realization_plan({})
    said = [m["text"] for m in run.chat if m.get("warning")]
    assert len(said) == 1 and "Build slack_sender.py" in said[0] and K30 in said[0], said
    wf = {"name": "Build slack_sender.py"}
    run._place_wf(wf, {}, None)
    assert wf["known_gaps"] == [K30]
    folder(run, small(), monkeypatch)
    fmt, task, extra = audited(run, monkeypatch, [])
    assert f"  - Build slack_sender.py: {K30}" in task.splitlines() and "not a known gap" not in task


def test_p62_a_proposal_judged_late_reads_every_done_workflow_of_its_stage(j2ft, inbox_run, monkeypatch):
    run, judged = inbox_run, []
    run.real = {"plan": {"workflows": [planned("Build config"), planned("Build sender", inputs_from=["Build config"]),
                                       planned("Build test", inputs_from=["Build sender"]), {**planned("Write docs"), "stage": "design"}]},
                "checklist": []}
    run.workflows = [{"id": f"W-{i}", "name": n, "status": "done", "stage": st} for i, (n, st) in
                     enumerate([("Build config", "build"), ("Build sender", "build"), ("Build test", "build"), ("Write docs", "design")], 1)]
    monkeypatch.setattr(j2ft.j2_change, "judged", lambda s, g, plan, c, m, names, change=None, previous=None: judged.append(plan) or {
        n: {"score": 0.9, "weakest": None, "missing": []} for n in names})
    run._late_judge([digest_row(name="Fix the test run", revises="W-3", dependencies=[])])
    spec = next(w for w in judged[0]["workflows"] if w["name"] == "Fix the test run")
    assert spec["inputs_from"] == ["Build sender", "Build config", "Build test"]      # its own first; not "Write docs": another stage


def scripted_judge(j2ft, monkeypatch, passes):
    """The judge: make_config passes; digest_send_record passes only when `passes(plan)`, else it lacks inputs. Its calls, and no
    improvement in place."""
    judged, improved = [], []
    monkeypatch.setattr(j2ft.j2_change, "judged", lambda s, g, plan, c, m, names, change=None, previous=None: judged.extend(names) or {
        n: {"score": 0.9, "weakest": None, "missing": []} if n == "make_config" or passes(plan)
        else {"score": 0.62, "weakest": "inputs", "missing": [MISSING]} for n in names})
    monkeypatch.setattr(j2ft.j2_change, "improve", lambda *a, **k: improved.append(1) or (a[2], []))
    return judged, improved


def test_p63_a_rejection_on_inputs_brings_the_producing_workflow_first(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    judged, improved = scripted_judge(j2ft, monkeypatch, lambda plan: "make_config" in json.dumps(plan))
    run._agree([digest_row()])
    assert run.rejections[-1]["key"] == ["judge", "inputs", "digest_send_record"] and not improved
    told = run.rejections[-1]["reason"]
    assert MISSING in told and "propose first a workflow that makes each input it lacks" in told
    run._agree([digest_row()])      # sent back as it was: refused on the judge's verdict, kept for that row (not judged again)
    assert run.rejections[-1]["key"] == ["judge", "inputs", "digest_send_record"] and judged == ["digest_send_record"]      # D766
    run._agree([PRODUCER, digest_row(dependencies=["make_config"])])
    got = {w["name"]: w for w in run.workflows}
    assert set(got) == {"make_config", "digest_send_record"}, run.rejections[-2:]
    assert got["digest_send_record"]["dependencies"] == ["make_config"]


def test_p64_the_judges_second_identical_rejection_asks_the_requester_and_stops_proposing(j2ft, inbox_run, monkeypatch):
    run = inbox_run
    run.real = {"plan": {"workflows": []}, "checklist": []}
    judged, _ = scripted_judge(j2ft, monkeypatch, lambda plan: False)
    agents = Agents(run, monkeypatch, identity=lambda fmt, task: {"edits": [], "why": "", "plain": ""})
    run._agree([digest_row()])
    run._agree([PRODUCER])      # other work in between: the repeat is not in a row
    assert run.turn == "coordination"
    run._agree([digest_row(dependencies=["make_config"])])
    assert run.turn == "identity" and run.handoff["kind"] == "limit", (run.turn, run.handoff)
    assert MISSING in run.handoff["reason"] and "the judge held it back twice" in run.handoff["reason"]
    assert agents.count("identity") == 0 and judged.count("digest_send_record") == 2      # asked, never edited in place
    assert [w["name"] for w in run.workflows] == ["make_config"]
