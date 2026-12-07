"""`GET /api/audit-scores`: the scores the confidence judge and Audit wrote for a run, read back from the run's own files (D569).

Every run folder here is made of the files a real engine run wrote (`tests/fixtures/audit_scores/mock-run`: realization.json, workflows.json without
its atoms, audits.json and artifacts.json of a run of the engine in mock mode), with the values a test is about changed ON PURPOSE and said so in the
test. The route only reads: nothing here starts a run or calls a model, and the bodies are compared whole."""
import copy
import json
import os
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from sutra_app.engine import audit_scores, j2_realization
from sutra_app.engine.api import mount
from sutra_app.library.evaluation import PLAN_GATE
from test_engine_api_scope import publish          # what the host writes for the team's current run (this folder has no __init__.py: pytest puts it on sys.path)

REAL = Path(__file__).resolve().parents[1] / "fixtures" / "audit_scores" / "mock-run"
NAMES = ("realization.json", "workflows.json", "audits.json", "artifacts.json")
URL = "/api/audit-scores?dept=web"


def real() -> dict:
    """The four files of the real run, parsed fresh (a test changes its own copy)."""
    return {name: json.loads((REAL / name).read_text(encoding="utf-8")) for name in NAMES}


def workflow(files: dict, ref: str) -> dict:
    return next(w for w in files["workflows.json"] if w["id"] == ref)


def audited(files: dict, item: int) -> dict:
    return next(r for r in files["audits.json"][-1]["results"] if r["item"] == item)


@pytest.fixture
def api(fake_services):
    svc = fake_services
    svc.add_department("web")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    mount(app, svc)
    return svc, TestClient(app, raise_server_exceptions=False)


def make_run(svc, files: dict, dept: str = "web", **more):
    """A run folder of `files` that the host has published, so it is the team's CURRENT run when no `run` is asked for (an unpublished one is idle)."""
    ref = svc.add_run(dept, files={**files, **more})
    publish(svc, ref, status="done")
    return ref


def step(ref, name, score, items, passed="same", verdict="same"):
    """The expected row of a step: the verdict is the first item's unless said, `passed` is score >= 0.8 unless said."""
    return {"ref": ref, "name": name, "score": score, "passed": (None if score is None else score >= 0.8) if passed == "same" else passed,
            "verdict": (items[0]["verdict"] if items else None) if verdict == "same" else verdict,
            "verdict_passed": (items[0]["passed"] if items else None) if verdict == "same" else None, "items": items}


def item(n, verdict="PASS", passed=True):
    return {"item": n, "verdict": verdict, "passed": passed}


# ---- the run the tests below change: three workflows that Audit judged differently, one with a judge of its own, one nobody scored ---------------------
def scored_files() -> dict:
    """The real run, then (on purpose): the judge marked 'Build item 3' 0.62 (weakest of the plan), a fix judged late marked W-6 0.55 (its own `judge`,
    over the plan's 0.95), nobody scored 'Build item 6', W-2 also covers item 2; Audit's item 3 is NEEDS_REVISION (pass false), item 6 PASS_WITH_WARNING,
    and it wrote no row for item 7."""
    f = real()
    f["realization.json"]["scores"]["Build item 3"]["score"] = 0.62
    f["realization.json"]["scores"]["Build item 3"]["weakest"] = "inputs"
    f["realization.json"]["plan_confidence"] = 0.55
    del f["realization.json"]["scores"]["Build item 6"]
    workflow(f, "W-6")["judge"] = {"score": 0.55, "weakest": "method", "missing": [], "rounds": [0.55], "ready": False, "zone": "operate", "stage": "build", "note": None}
    workflow(f, "W-2")["covers"] = [2, 1]
    audited(f, 3).update(verdict="NEEDS_REVISION", **{"pass": False})
    audited(f, 6).update(verdict="PASS_WITH_WARNING")
    f["audits.json"][-1]["results"] = [r for r in f["audits.json"][-1]["results"] if r["item"] != 7]
    return f


SCORED = {
    "workflow": {"score": 0.55, "gate": 0.8, "passed": False},
    "steps": [
        step("W-1", "Plan", 0.95, []),
        step("W-2", "Build item 1", 0.95, [item(1), item(2)]),
        step("W-3", "Build item 2", 0.95, [item(2)]),
        step("W-4", "Build item 3", 0.62, [item(3, "NEEDS_REVISION", False)]),
        step("W-5", "Build item 4", 0.95, [item(4)]),
        step("W-6", "Build item 5", 0.55, [item(5)]),
        step("W-7", "Build item 6", None, [item(6, "PASS_WITH_WARNING")]),
        step("W-8", "Build item 7", 0.95, []),
    ],
    "files": [{"path": "site/index.html", "result": "NEEDS_REVISION", "passed": False, "items": [1, 2, 3, 5, 6]}],
}


def test_a_scored_run_answers_exactly_what_the_engine_wrote(api):
    svc, client = api
    make_run(svc, scored_files())
    got = client.get(URL)
    assert got.status_code == 200 and got.headers["content-type"].startswith("application/json")
    assert got.json() == SCORED


def test_the_judge_of_a_workflow_is_its_score_and_nothing_scored_is_null_never_the_runs_or_the_plans(api):
    """W-6's own `judge` (0.55) wins over the plan's mark for its name (0.95); W-7 has neither, so its score is null and it is NOT the run's 0.55."""
    svc, client = api
    make_run(svc, scored_files())
    steps = {s["ref"]: s for s in client.get(URL).json()["steps"]}
    assert (steps["W-6"]["score"], steps["W-6"]["passed"]) == (0.55, False)
    assert (steps["W-7"]["score"], steps["W-7"]["passed"]) == (None, None)
    assert (steps["W-4"]["score"], steps["W-5"]["score"]) == (0.62, 0.95), "each workflow has its own mark; none is the run's"


def test_a_step_covers_only_the_items_it_says_and_audit_judged(api):
    """W-8 covers item 7 and Audit wrote no row for it: no item and no verdict, not a guess. W-1 covers none. W-2's items come in item order."""
    svc, client = api
    make_run(svc, scored_files())
    steps = {s["ref"]: s for s in client.get(URL).json()["steps"]}
    assert steps["W-8"]["items"] == [] and steps["W-8"]["verdict"] is None
    assert steps["W-1"]["items"] == [] and steps["W-1"]["verdict"] is None
    assert [i["item"] for i in steps["W-2"]["items"]] == [1, 2]


def test_a_file_says_the_weakest_verdict_of_the_items_its_makers_cover(api):
    """site/index.html is made by W-2, W-3, W-4, W-6, W-7 and W-8 (artifacts.json): items 1, 2, 3, 5 and 6 were judged, 7 was not. Item 3 did not pass."""
    svc, client = api
    make_run(svc, scored_files())
    assert client.get(URL).json()["files"] == [{"path": "site/index.html", "result": "NEEDS_REVISION", "passed": False, "items": [1, 2, 3, 5, 6]}]


def test_files_with_no_judged_item_have_a_null_result_each_with_its_own_items(api):
    """prd.md is made by W-3 alone (item 2: PASS); hld.md names no maker; business_report.md is made by W-1, which covers no item."""
    svc, client = api
    f = scored_files()
    base = {"kind": "type", "depends_on": [], "version": None, "sha256": "", "time": "2026-12-07T17:12:56", "deliverable": True}
    f["artifacts.json"]["rows"] += [
        {**base, "name": "PRD", "type": "prd", "form": "document", "file": "prd.md", "workflows": ["W-3"]},
        {**base, "name": "HLD", "type": "hld", "form": "document", "file": "hld.md", "workflows": []},
        {**base, "name": "Report", "type": "business_report", "form": "document", "file": "business_report.md", "workflows": ["W-1"]},
    ]
    make_run(svc, f)
    assert client.get(URL).json()["files"] == [
        {"path": "site/index.html", "result": "NEEDS_REVISION", "passed": False, "items": [1, 2, 3, 5, 6]},
        {"path": "prd.md", "result": "PASS", "passed": True, "items": [2]},
        {"path": "hld.md", "result": None, "passed": None, "items": []},
        {"path": "business_report.md", "result": None, "passed": None, "items": []},
    ]


def test_the_run_as_a_whole_is_its_plan_confidence_against_the_gate(api):
    svc, client = api
    f = real()
    make_run(svc, f)
    assert client.get(URL).json()["workflow"] == {"score": 0.95, "gate": 0.8, "passed": True}
    f["realization.json"]["plan_confidence"] = 0.8
    make_run(svc, f)
    assert client.get(URL).json()["workflow"] == {"score": 0.8, "gate": 0.8, "passed": True}, "at the gate passes: the judge's rule is `score < gate` fails"
    f["realization.json"]["plan_confidence"] = 0.79
    make_run(svc, f)
    assert client.get(URL).json()["workflow"] == {"score": 0.79, "gate": 0.8, "passed": False}


def test_the_gate_is_the_one_the_engine_judges_by():
    assert PLAN_GATE == j2_realization.THRESHOLD == 0.8


# ---- nothing written: an honest, valid, empty body ---------------------------------------------------------------------------------------------------
NOTHING = {"workflow": {"score": None, "gate": 0.8, "passed": None}, "steps": [], "files": []}


def test_a_run_with_no_score_file_is_an_empty_but_valid_body(api):
    svc, client = api
    make_run(svc, {"goal.json": {"statement": "x"}})
    got = client.get(URL)
    assert (got.status_code, got.json()) == (200, NOTHING)


def test_a_team_with_no_run_is_the_same_empty_body_not_a_404(api):
    _, client = api
    assert (client.get(URL).status_code, client.get(URL).json()) == (200, NOTHING)


def test_a_run_that_was_only_planned_has_the_runs_score_and_no_steps_or_files(api):
    svc, client = api
    make_run(svc, {"realization.json": real()["realization.json"]})
    assert client.get(URL).json() == {"workflow": {"score": 0.95, "gate": 0.8, "passed": True}, "steps": [], "files": []}


def test_a_run_with_no_realization_scores_nothing_but_still_has_the_audits_verdicts(api):
    """Realization off: no judge scored anything, so no number is shown for a workflow; Audit's verdicts are still there."""
    svc, client = api
    f = real()
    del f["realization.json"]
    make_run(svc, f)
    got = client.get(URL).json()
    assert got["workflow"] == NOTHING["workflow"]
    assert [(s["ref"], s["score"], s["passed"], s["verdict"]) for s in got["steps"]] == [
        ("W-1", None, None, None)] + [(f"W-{n + 1}", None, None, "PASS") for n in range(1, 8)]
    assert got["files"] == [{"path": "site/index.html", "result": "PASS", "passed": True, "items": [1, 2, 3, 5, 6, 7]}]


@pytest.mark.parametrize("bad", [1.7, -0.1, "0.9", True, None, [0.9], {"v": 0.9}, float("nan"), float("inf")])
def test_a_value_that_is_not_a_score_is_null_never_clamped_or_converted(api, bad):
    svc, client = api
    f = real()
    f["realization.json"]["plan_confidence"] = bad
    f["realization.json"]["scores"]["Build item 1"]["score"] = bad
    make_run(svc, f)
    got = client.get(URL).json()
    assert got["workflow"] == NOTHING["workflow"]
    assert next(s for s in got["steps"] if s["ref"] == "W-2")["score"] is None


def test_a_pass_flag_that_is_not_true_or_false_is_null_and_the_verdict_stays_as_written(api):
    svc, client = api
    f = real()
    audited(f, 2)["pass"] = "yes"
    del audited(f, 3)["pass"]
    make_run(svc, f)
    steps = {s["ref"]: s for s in client.get(URL).json()["steps"]}
    assert steps["W-3"]["items"] == [item(2, "PASS", None)] and steps["W-4"]["items"] == [item(3, "PASS", None)]


def test_damaged_and_odd_files_are_a_part_missing_never_an_error(api):
    svc, client = api
    f = real()
    make_run(svc, {"realization.json": "{not json", "workflows.json": json.dumps({"id": "W-1"}), "audits.json": "[1, 2, null, {\"results\": 7}]",
                   "artifacts.json": f["artifacts.json"]})
    got = client.get(URL)
    assert (got.status_code, got.json()["workflow"], got.json()["steps"]) == (200, NOTHING["workflow"], [])


def test_the_audit_is_the_last_one_and_a_board_recheck_is_not_an_audit(api):
    svc, client = api
    f = real()
    first = copy.deepcopy(f["audits.json"][-1])
    for r in first["results"]:
        r.update(verdict="NEEDS_REVISION", **{"pass": False})
    f["audits.json"] = [first, f["audits.json"][-1], {"kind": "recheck", "trigger": "q", "doc": "prd", "version": 1, "t": "2026-12-07T17:13:00",
                                                      "results": [{"atom": "W-2.a1", "check": "x", "pass": False, "evidence": "e"}]}]
    make_run(svc, f)
    assert {s["verdict"] for s in client.get(URL).json()["steps"]} == {None, "PASS"}, "the second audit, not the first, and not the re-check after it"


@pytest.mark.parametrize("rows, expected", [
    ([("PASS", True), ("PASS_WITH_WARNING", True), ("NEEDS_REVISION", False)], "NEEDS_REVISION"),       # a failure first
    ([("PASS", True), ("PASS_WITH_WARNING", True), ("PASS", True)], "PASS_WITH_WARNING"),                # then a warning
    ([("PASS", True), ("TO_BE_CONFIRMED", None), ("PASS_WITH_WARNING", True)], "TO_BE_CONFIRMED"),      # a row with no pass flag is not a pass
    ([("PASS", True), ("WITHDRAWN", True)], "PASS"),                                                     # equals: the lowest item number
    ([("BLOCKED_BY_EVIDENCE", False), ("NEEDS_REVISION", False)], "BLOCKED_BY_EVIDENCE"),                # equals: the lowest item number
])
def test_the_verdict_of_several_items_is_the_weakest_and_the_lowest_item_among_equals(rows, expected):
    judged = [audit_scores.ItemResult(item=i + 1, verdict=v, passed=p) for i, (v, p) in enumerate(rows)]
    assert audit_scores.headline(judged).verdict == expected
    assert audit_scores.headline([]) is None


# ---- which run, and who may ask -------------------------------------------------------------------------------------------------------------------------
def test_a_saved_run_is_read_by_its_own_id_and_the_current_run_by_none(api):
    svc, client = api
    old = make_run(svc, real())
    new = make_run(svc, scored_files())
    assert client.get(URL).json() == SCORED, "no run named: the team's current run, the newest"
    assert client.get(f"{URL}&run={new.run_id}").json() == SCORED
    got = client.get(f"{URL}&run={old.run_id}").json()
    assert got["workflow"]["score"] == 0.95 and {s["score"] for s in got["steps"]} == {0.95} and {s["verdict"] for s in got["steps"]} == {None, "PASS"}


def test_a_run_that_does_not_exist_or_is_another_teams_or_has_a_bad_id_is_404(api):
    svc, client = api
    svc.add_department("sales")
    other = make_run(svc, real(), dept="sales")
    mine = make_run(svc, real())
    for bad in ("j2-20990101-000000-0000", other.run_id, "../x", "j2-..%2f..", "j2-a/b", "nope", "j2-", "j2-x.y", "%2e%2e", "j2-%00"):
        got = client.get(f"{URL}&run={bad}")
        assert (got.status_code, got.json()) == (404, {"error": "not_found"}), bad
    assert client.get(f"/api/audit-scores?dept=sales&run={other.run_id}").status_code == 200
    assert client.get(f"{URL}&run={mine.run_id}").status_code == 200


def test_the_team_is_named_in_the_query_and_must_be_a_team(api):
    _, client = api
    assert (client.get("/api/audit-scores").status_code, client.get("/api/audit-scores").json()) == (400, {"error": "dept_required"})
    assert client.get("/api/audit-scores?dept=Web").status_code == 400
    assert (client.get("/api/audit-scores?dept=nope").status_code, client.get("/api/audit-scores?dept=nope").json()) == (404, {"error": "not_found"})


def test_it_needs_no_token_and_is_a_read_only_route(api):
    svc, client = api
    make_run(svc, real())
    assert client.get(URL).status_code == 200
    for method in ("post", "put", "delete", "patch"):
        assert getattr(client, method)(URL, headers={"X-Sutra-Token": svc.token}).status_code == 405, method


# ---- the folder is the only place it reads --------------------------------------------------------------------------------------------------------------
def test_a_record_that_is_a_link_to_a_file_outside_the_run_folder_is_not_read(api, tmp_path):
    svc, client = api
    ref = make_run(svc, real())
    folder = svc.data_dir / ref.dir
    outside = tmp_path / "outside.json"
    outside.write_text(json.dumps({"plan_confidence": 0.99, "scores": {"Build item 3": {"score": 0.99}}}), encoding="utf-8")
    (folder / "realization.json").unlink()
    (folder / "realization.json").symlink_to(outside)
    audits = tmp_path / "outside-audits.json"
    audits.write_text(json.dumps([{"results": [{"item": 1, "verdict": "PASS", "pass": True}]}]), encoding="utf-8")
    (folder / "audits.json").unlink()
    (folder / "audits.json").symlink_to(audits)
    got = client.get(URL).json()
    assert got["workflow"] == NOTHING["workflow"], "the plan confidence of a file outside the folder is not the run's"
    assert {s["score"] for s in got["steps"]} == {None} and {s["verdict"] for s in got["steps"]} == {None}, "nor are its marks and verdicts"


def test_a_link_that_stays_inside_the_run_folder_is_the_runs_own_file(api):
    svc, client = api
    f = real()
    ref = make_run(svc, {k: v for k, v in f.items() if k != "realization.json"}, **{"kept/plan.json": f["realization.json"]})
    folder = svc.data_dir / ref.dir
    (folder / "realization.json").symlink_to(folder / "kept" / "plan.json")
    assert client.get(URL).json()["workflow"]["score"] == 0.95


def test_a_record_larger_than_the_cap_is_not_read(api, monkeypatch):
    svc, client = api
    make_run(svc, real())
    monkeypatch.setattr(audit_scores, "MAX_BYTES", 100)
    assert client.get(URL).json() == {**NOTHING, "files": [{"path": "site/index.html", "result": None, "passed": None, "items": []}]}, "no score, no step; the file is still listed"


def snapshot(folder: Path) -> dict:
    return {str(p.relative_to(folder)): (p.stat().st_size, p.stat().st_mtime_ns) for p in sorted(folder.rglob("*"))}


def test_the_route_only_reads_files_it_starts_no_run_and_calls_no_model_and_writes_nothing(api, monkeypatch):
    svc, client = api
    ref = make_run(svc, scored_files())
    folder = svc.data_dir / ref.dir
    before = snapshot(folder)
    started = []
    for target in ("Popen", "run", "call", "check_output"):
        monkeypatch.setattr(f"subprocess.{target}", lambda *a, **k: started.append((a, k)))
    monkeypatch.setattr("os.system", lambda *a, **k: started.append(a))
    from sutra_app.engine import llm
    monkeypatch.setattr(llm, "ask", lambda *a, **k: started.append(a), raising=False)
    for _ in range(3):
        assert client.get(f"{URL}&run={ref.run_id}").json() == SCORED
    assert started == [] and svc.deliveries == [] and svc.stops == []
    assert snapshot(folder) == before and {p.name for p in svc.data_dir.rglob("*") if p.is_file()} >= set(NAMES)


def test_a_secret_in_a_name_is_redacted_like_every_engine_body(api):
    svc, client = api
    f = real()
    workflow(f, "W-2")["name"] = "Build with hunter2-key"
    make_run(svc, f)
    svc.secrets.append("hunter2-key")
    body = client.get(URL).text
    assert "hunter2-key" not in body and "[redacted]" in body


# ---- the body is closed ---------------------------------------------------------------------------------------------------------------------------------
def objects(schema: dict) -> list[dict]:
    return [d for d in schema["$defs"].values() if d.get("type") == "object"] + [schema]


def test_every_model_of_the_body_is_closed_and_the_served_body_is_the_model_dumped(api):
    svc, client = api
    make_run(svc, scored_files())
    schema = audit_scores.AuditScores.model_json_schema()
    assert len(objects(schema)) == 5 and all(o["additionalProperties"] is False for o in objects(schema))
    body = client.get(URL).json()
    assert audit_scores.AuditScores.model_validate(body).model_dump(mode="json") == body, "what is served is what the closed model holds, nothing more"
    assert set(body) == {"workflow", "steps", "files"} and set(body["workflow"]) == {"score", "gate", "passed"}
    assert all(set(s) == {"ref", "name", "score", "passed", "verdict", "verdict_passed", "items"} for s in body["steps"])
    assert all(set(x) == {"item", "verdict", "passed"} for s in body["steps"] for x in s["items"])
    assert all(set(x) == {"path", "result", "passed", "items"} for x in body["files"])


@pytest.mark.parametrize("path, extra", [(("workflow",), {"more": 1}), (("steps", 0), {"more": 1}), (("steps", 1, "items", 0), {"more": 1}), (("files", 0), {"more": 1}), ((), {"more": 1})])
def test_a_field_nobody_declared_is_refused_at_every_level(api, path, extra):
    svc, client = api
    make_run(svc, scored_files())
    body = client.get(URL).json()
    target = body
    for key in path:
        target = target[key]
    target.update(extra)
    with pytest.raises(ValueError):
        audit_scores.AuditScores.model_validate(body)


@pytest.mark.parametrize("path, bad", [(("workflow", "score"), "0.9"), (("workflow", "score"), 1.5), (("workflow", "passed"), 1), (("steps", 1, "score"), True),
                                      (("steps", 1, "ref"), 3), (("files", 0, "items"), ["1"])])
def test_the_model_is_strict_a_string_a_bool_or_an_out_of_range_number_is_not_a_score(api, path, bad):
    svc, client = api
    make_run(svc, scored_files())
    body = client.get(URL).json()
    target = body
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = bad
    with pytest.raises(ValueError):
        audit_scores.AuditScores.model_validate(body)
