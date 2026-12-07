"""D557 (P89): every workflow with a certainty zone states how it runs, and its builder calls run on it.

A registered workflow that has a zone (`certainty`, realization on) carries `how` (check, model, effort, backup, template, skills,
reason) from `model_choice`; Adaptation states `check`, and the validator refuses `check: "code"` without a test check. A builder
call (`W-n`) takes its model and effort from the `how`, the backup after two failed check runs (`check_fails`). Neither key ever
reaches an agent's state. A run with realization off, or a workflow with no zone, stores no `how` and its calls are as before.
"""
import json
from pathlib import Path

from sutra_app.engine import llm, model_choice
from test_engine_host import BREW_LAB, QUIET, Running, j2   # noqa: F401  (j2 is a fixture)

KEYS = {"check", "check_from", "model", "effort", "backup", "template", "skills", "reason"}
RUN = "j2-20261207-100000-7f3a"


class RecordingPort(llm.ScriptedPort):
    """The mock port, keeping every request it was sent."""

    def __init__(self, *args, **kw):
        super().__init__(*args, **kw)
        self.seen = []

    def complete(self, req, on_progress=None):
        self.seen.append(req)
        return super().complete(req, on_progress)


def finished_run(make_run_dir, realization):
    """A whole mock Brew Lab run: its workflows.json and every request its port got."""
    port = {}

    def make(*, sink, mock, task, paths):
        port["p"] = RecordingPort(usage_sink=sink)
        return port["p"]
    run_dir = make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_REALIZATION": realization})
    assert Running(run_dir, "--mock", make_port=make).wait(180) == 0      # a loaded machine takes a minute or more for one run
    return json.loads((Path(run_dir) / "workflows.json").read_text(encoding="utf-8")), port["p"].seen


def signals(w):
    return [x.get(k) for a in w.get("atoms") or [] for f, k in (("verification", "type"), ("expected_output", "kind"))
            for x in a.get(f) or [] if isinstance(x, dict)]


def test_every_workflow_with_a_zone_states_its_how_and_its_builder_runs_on_it(j2, make_run_dir):
    wfs, seen = finished_run(make_run_dir, "1")
    zoned = [w for w in wfs if w.get("certainty")]
    assert zoned
    table = model_choice.load()["table"]
    for w in zoned:
        h = w["how"]
        box = table["decided" if w["certainty"] == "operate" else "open"][h["check"]]
        assert set(h) == KEYS and h["model"] == box["model"] and h["backup"] == box["backup"]
        assert h["effort"] == box["effort"], "a mock run's builders have no tools, so no effort floor applies"
        assert h["template"] == "none" and h["skills"] == [] and h["reason"]
        if h["check_from"] == "checks":
            assert h["check"] == model_choice.read_check(signals(w))
        built = [r for r in seen if r.tag.function == w["id"] and r.tag.purpose == "agent_turn"]
        assert built, w["id"]
        for r in built:
            assert r.provider == "claude" and r.effort == h["effort"] and r.model in (h["model"], h["backup"])
        if not w.get("check_fails"):
            assert {r.model for r in built} == {h["model"]}
    others = [r for r in seen if r.tag.purpose == "agent_turn" and not j2.is_wf_agent(r.tag.function)]
    assert others and all(r.provider is None and r.model is None and r.effort in ("low", "high") for r in others)
    code_words = {w["how"]["reason"] for w in zoned if w["how"]["check_from"] == "checks"}      # code's own reason, said nowhere else
    leaked = [r.tag.function for r in seen for text in (r.system, r.user)
              if '"check_from"' in text or '"check_fails"' in text or any(x in text for x in code_words)]
    assert not leaked, "no prompt of the run carries a how or a check count"


def test_a_run_without_realization_stores_no_how_and_sends_no_pick(j2, make_run_dir):
    wfs, seen = finished_run(make_run_dir, "0")
    assert wfs and all("how" not in w and "check_fails" not in w and not w.get("certainty") for w in wfs)
    assert seen and all(r.provider is None and r.model is None for r in seen)
    assert {r.effort for r in seen if r.tag.purpose == "agent_turn"} <= {"low", "high"}


def test_check_problem_refuses_a_false_code_claim_and_accepts_the_rest(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)

    def wf(check, ver, exp=()):
        return {"name": "x", "kind": "build", "check": check,
                "atoms": [{"verification": [{"type": t} for t in ver], "expected_output": [{"kind": k} for k in exp]}]}
    refused = run._check_problem(wf("code", ["file-exists"]))
    assert len(refused) == 1 and "needs a test check" in refused[0]
    assert run._check_problem(wf("code", ["test-passed"])) == []
    assert run._check_problem(wf("code", ["file-exists"], ["behavior"])) == [], \
        "a page workflow whose only test is a behavior expected output may state code"
    assert run._check_problem(wf("judge", [])) == [] and run._check_problem(wf(None, [])) == []
    assert run._check_problem(wf("maybe", ["test-passed"])), "a check that is neither code nor judge is refused"
    assert run._check_signals({"atoms": [{"verification": [{"type": "grep-count"}, "loose"],
                                          "expected_output": [{"kind": "behavior"}]}, "loose"]}) == ["grep-count", "behavior"]


def test_a_false_code_claim_is_an_atom_check_problem_and_gets_the_one_retry(j2, tmp_path, monkeypatch):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    monkeypatch.setattr(run, "_atom_problems", lambda w, pool=(): [])
    resent = []

    def call(fn, fmt, task, mock, **kw):
        resent.append(task)
        return {"workflows": [{"name": "page", "kind": "build", "check": "judge", "atoms": [{"verification": [{"type": "file-exists"}]}]}]}
    monkeypatch.setattr(run, "call", call)
    first = {"workflows": [{"name": "page", "kind": "build", "check": "code", "atoms": [{"verification": [{"type": "file-exists"}]}]}]}
    out = run._atoms_checked(first, "{}", "TASK", lambda: "{}")
    assert len(resent) == 1 and "THE VALIDATOR REJECTED" in resent[0] and "needs a test check" in resent[0]
    assert [w["check"] for w in out["workflows"]] == ["judge"]


def test_the_agents_state_never_carries_how_or_check_fails(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    run.workflows = [{"id": "W-1", "how": {"model": "haiku"}, "check_fails": 1, "atoms": [], "cost": 5}]
    for blind in (True, False):
        assert all("how" not in w and "check_fails" not in w for w in run._wfs_state(blind))
    assert [w["id"] for w in run._wfs_state(False)] == ["W-1"] and run._wfs_state(False)[0]["cost"] == 5
    assert "how" in run.workflows[0] and run.workflows[0]["check_fails"] == 1, "the run's own record keeps them"
    for fn in ("identity", "adaptation", "priority"):
        assert all("how" not in w and "check_fails" not in w for w in json.loads(run.state(fn))["workflows"])


def test_prioritys_envelope_check_prompt_carries_neither_how_nor_check_fails(j2, tmp_path, monkeypatch):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    run.workflows = [{"id": "W-1", "name": "page", "status": "registered", "cost": 5, "charged": True, "calls_used": 2,
                      "retries_used": 0, "envelope": {"model_call_limit": 2}, "atoms": [],
                      "how": {"model": "haiku", "effort": "low", "backup": "sonnet"}, "check_fails": 1}]
    asked = []

    class Asked(Exception):
        pass

    def call(fn, fmt, task, mock, **kw):
        asked.append(task)
        raise Asked
    monkeypatch.setattr(run, "call", call)
    try:
        run._priority_envelope({"wid": "W-1"})
    except Asked:
        pass
    assert len(asked) == 1 and asked[0].startswith('RUN ENVELOPE CHECK for {"id": "W-1"')
    assert '"how"' not in asked[0] and "check_fails" not in asked[0] and "haiku" not in asked[0]
    assert "over limit (model calls: 2 of 2 used). Budget " in asked[0]


def test_a_builder_call_runs_on_the_how_and_other_calls_are_as_before(j2, tmp_path, monkeypatch):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)
    run.set_output("website")
    j2.add_workflow_agent("W-1")
    j2.add_workflow_agent("W-2")
    run.workflows = [{"id": "W-1", "section": "W-1", "atoms": [], "status": "running",
                      "how": {"model": "haiku", "effort": "medium", "backup": "sonnet"}},
                     {"id": "W-2", "section": "W-2", "atoms": [], "status": "running"}]
    got = []

    def ask(tag, *args, **kw):
        got.append(kw)
        return '{"say": "ok"}'
    monkeypatch.setattr(j2, "_ask", ask)
    reply = lambda: '{"say": "ok"}'
    run.call("W-1", '{"say": str}', "build", reply, json_reply=True)
    assert got[-1]["effort"] == "medium" and got[-1]["provider"] == "claude" and got[-1]["model"] == "haiku"
    run.workflows[0]["check_fails"] = 1
    run.call("W-1", '{"say": str}', "build", reply, json_reply=True)
    assert got[-1]["model"] == "haiku", "one failed check run keeps the model"
    run.workflows[0]["check_fails"] = 2
    run.call("W-1", "write the section", "build", reply, json_reply=False)
    assert got[-1]["model"] == "sonnet" and got[-1]["effort"] == "medium", "the backup after two failed check runs"
    run.call("identity", '{"say": str}', "intake", reply, json_reply=True)
    assert got[-1]["effort"] == "low" and "model" not in got[-1] and "provider" not in got[-1]
    run.call("W-2", "write the section", "build", reply, json_reply=False)
    assert got[-1]["effort"] == "high" and "model" not in got[-1] and "provider" not in got[-1]
    assert run._how_pick("W-3") is None and run._how_pick("identity") is None


def test_a_failed_check_run_is_counted_on_the_workflow(j2, tmp_path):
    run = j2.J2Run(run_dir=tmp_path / "runs" / RUN)

    def wf(wid, how=True):
        return {"id": wid, "section": wid, "status": "running", **({"how": {"model": "haiku", "backup": "sonnet"}} if how else {}),
                "atoms": [{"id": f"{wid}.a1", "goal": "the page exists", "expected_output": [],
                           "verification": [{"text": "the page exists", "type": "file-exists", "target": "index.html", "expect": True}]}]}
    failing, passing, zoneless = wf("W-1"), wf("W-2"), wf("W-3", how=False)
    run.workflows = [failing, passing, zoneless]
    assert run._run_checks(failing, 1, "<html></html>")
    assert failing["check_fails"] == 1
    assert run._how_pick("W-1")["model"] == "haiku"
    assert run._run_checks(failing, 2, "<html></html>")
    assert failing["check_fails"] == 2 and run._how_pick("W-1")["model"] == "sonnet"
    assert run._run_checks(zoneless, 1, "<html></html>")
    assert "check_fails" not in zoneless, "a workflow without a how keeps its record as before"
    site = Path(run.dir) / "site"
    site.mkdir(parents=True, exist_ok=True)
    (site / "index.html").write_text("<html></html>", encoding="utf-8")
    assert run._run_checks(passing, 1, "<html></html>") == []
    assert "check_fails" not in passing, "a passing check run leaves the key absent"
    saved = json.loads((Path(run.dir) / "workflows.json").read_text(encoding="utf-8"))
    assert [w.get("check_fails") for w in saved] == [2, None, None], "the count is in the saved record"


HOW = {"check": "code", "check_from": "adaptation", "model": "haiku", "effort": "low", "backup": "sonnet", "template": "none",
       "skills": [], "reason": "settings are given"}


def part_snapshot(with_how):
    return {"workflows": [{"id": "W-1", "section": "s", "name": "Hero copy", "status": "done", "atoms": [{"goal": "g"}],
                           **({"how": dict(HOW)} if with_how else {})},
                          {"id": "W-2", "section": "s", "name": "Fix the hero copy", "revises": "W-1", "status": "done",
                           "atoms": [{"goal": "g"}]}]}


def test_a_parts_record_lists_how_each_of_its_workflows_runs():
    from sutra_app.engine import views
    assert views._part_how(part_snapshot(True), {}, "s") == [
        {"workflow": "W-1", "model": "haiku", "effort": "low", "template": "none", "skills": [], "reason": "settings are given"}
    ], "one entry per workflow of the part that has a how, in workflow order"
    assert views._part_how(part_snapshot(True), {}, "another part") == []


def test_a_part_of_an_older_run_has_an_empty_how():
    from sutra_app.engine import views
    assert views._part_how(part_snapshot(False), {}, "s") == []
