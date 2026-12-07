"""P88 (D550): Audit judges what a built program does, not only which files it has. Runs 7369 and a068 of the Pulse team:
25 of 26 items were "a file is in the folder", 14 behaviour items rode on one test file the builder wrote, and the real run
failed `-m pulse.main` (no module) after Pulse was declared workable, so Audit never saw it run. Made-up data only, in pytest
temp folders; no network, no model."""
import json
import sqlite3
import sys
from pathlib import Path

from test_audit_input_cut import folder, seen
from test_engine_patches import FT, j2ft, mock_mode, sort_run  # noqa: F401

from sutra_app.engine import probe

CALC = "def add(a, b):\n    return a - b\n"
SCEN = ("from calc import add\n\n"
        "def scenario_1_adds():\n    assert add(2, 2) == 4, f'2 + 2 should be 4, got {add(2, 2)}'\n\n"
        "def scenario_2_runs():\n    add(1, 1)\n\n"
        "def scenario_2_breaks():\n    {}['x']\n")
ITEMS = ["calc.add adds two numbers.", "calc.add can be called."]


def harness(j2ft, tmp_path, code):
    (tmp_path / "calc.py").write_text(CALC, encoding="utf-8")
    rr = j2ft.sandbox_rerun(str(tmp_path), [sys.executable, "{target}"], probe.HARNESS, 60,
                            extra=probe.scenario_files(code), tail=60000)
    return rr, probe.scenario_results(rr.get("output"))


# ---- the harness: each scenario's result, the folder never changed ------------------------------------------------------
def test_each_scenario_is_passed_failed_or_error_and_the_folder_is_untouched(j2ft, tmp_path):
    rr, res = harness(j2ft, tmp_path, SCEN)
    by = {x["name"]: x for x in res}
    assert by["scenario_1_adds"]["result"] == "failed" and "should be 4, got 0" in by["scenario_1_adds"]["detail"]
    assert by["scenario_1_adds"]["item"] == 1 and by["scenario_2_runs"]["result"] == "passed"
    assert by["scenario_2_breaks"]["result"] == "error" and "KeyError" in by["scenario_2_breaks"]["detail"]
    assert sorted(p.name for p in tmp_path.iterdir()) == ["calc.py"]      # the scenarios ran on a copy


def test_scenarios_that_do_not_load_are_one_error(j2ft, tmp_path):
    _, res = harness(j2ft, tmp_path, "import no_such_module_here\n")
    assert [x["result"] for x in res] == ["error"] and "no_such_module_here" in res[0]["detail"]


# ---- the entry point of a real run -------------------------------------------------------------------------------------
def test_a_module_the_real_run_cannot_find_from_its_folder_is_named(tmp_path):
    out, where = tmp_path / "built", tmp_path / "plan"
    (out / "pulse").mkdir(parents=True)
    where.mkdir()
    (out / "pulse" / "__init__.py").write_text("", encoding="utf-8")
    (out / "pulse" / "main.py").write_text("print('hi')\n", encoding="utf-8")
    said = probe.entry_problem([sys.executable, "-m", "pulse.main"], str(where), str(out))
    assert "no module pulse.main is found from" in said      # run 7369: the package was built elsewhere
    assert probe.entry_problem([sys.executable, "-m", "pulse.main"], str(out), str(out)) == ""
    assert "is not a folder" in probe.entry_problem([sys.executable, "-m", "x"], str(tmp_path / "gone"), str(out))
    assert probe.entry_problem(["node", "x.js"], str(where), str(out)) == ""      # only a python command is looked into


def test_a_script_must_exist_and_compile(tmp_path):
    (tmp_path / "ok.py").write_text("import os\n", encoding="utf-8")
    (tmp_path / "bad.py").write_text("def (:\n", encoding="utf-8")
    assert probe.entry_problem([sys.executable, "ok.py"], str(tmp_path), str(tmp_path)) == ""
    assert "does not compile" in probe.entry_problem([sys.executable, "bad.py"], str(tmp_path), str(tmp_path))
    assert "is in neither" in probe.entry_problem([sys.executable, "gone.py"], str(tmp_path), str(tmp_path))


def test_condition_c6_reads_every_built_real_run(sort_run, tmp_path):
    run = sort_run[0]()
    assert run._entry_condition(run._out_dir()) == (True, "no built workflow plans a real run")
    run.workflows = [{"id": "W-1", "status": "done", "real_run": {"command": [sys.executable, "-m", "nopkg.main"],
                                                                  "folder": str(tmp_path)}}]
    met, said = run._entry_condition(run._out_dir())
    assert not met and said.startswith("W-1: python -m nopkg.main would not start")
    (tmp_path / "nopkg").mkdir()
    (tmp_path / "nopkg" / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "nopkg" / "main.py").write_text("", encoding="utf-8")
    assert run._entry_condition(run._out_dir())[0]
    conds = json.loads((Path(probe.__file__).parent / "conditions" / "agent.json").read_text(encoding="utf-8"))["conditions"]
    assert {"id": "C6", "check": "real-run-entry", "gate": True}.items() <= next(c for c in conds if c["id"] == "C6").items()


# ---- Audit writes, code runs, a failed scenario fails its item --------------------------------------------------------------
def scenario_run(sort_run, monkeypatch, code=SCEN):
    run = sort_run[0]()
    folder(run, {"calc.py": CALC}, monkeypatch, items=ITEMS)
    monkeypatch.setattr(run, "_scenarios_wanted", lambda: True)
    monkeypatch.setattr(run, "out", {**run.out, "test_runner": [sys.executable, "{target}"]})
    calls, real = seen(run, monkeypatch), run.call

    def call(fn, fmt, task, mock, *a, **k):
        if '"code": str' in fmt:
            mock = lambda: json.dumps({"say": "Scenarios.", "code": code})      # noqa: E731
        return real(fn, fmt, task, mock, *a, **k)
    monkeypatch.setattr(run, "call", call)
    return run, calls


def test_audits_own_scenarios_reach_its_findings_and_are_kept(sort_run, monkeypatch):
    run, calls = scenario_run(sort_run, monkeypatch)
    r, extra = run._audit_doc(run.sites[-1], run.goal["done_when"])
    (_, wfmt, wtask), (_, _, ftask) = calls
    assert '"code": str' in wfmt and "never from the builder's code or tests" in wtask and "calc.py" in wtask
    assert "YOUR OWN SCENARIOS" in ftask and "should be 4, got 0" in ftask
    scen = extra["scenarios"]
    assert scen["file"] == "audit_scenarios/v1.py" and (Path(run.dir) / scen["file"]).read_text(encoding="utf-8") == SCEN.strip()
    assert {x["result"] for x in scen["results"]} == {"passed", "failed", "error"}
    assert any("Audit's own scenarios on v1" in m["text"] for m in run.chat)


def test_scenarios_are_reused_until_one_cannot_run_or_the_items_change(sort_run, monkeypatch):
    clean = SCEN.replace("def scenario_2_breaks():\n    {}['x']\n", "")
    run, calls = scenario_run(sort_run, monkeypatch, clean)
    run._audit_doc(run.sites[-1], run.goal["done_when"])
    run._audit_doc(run.sites[-1], run.goal["done_when"])
    assert sum('"code": str' in fmt for _, fmt, _ in calls) == 1      # no error: written once, run again
    run.goal["done_when"] = ITEMS + ["calc.add is fast."]
    run._audit_doc(run.sites[-1], run.goal["done_when"])
    assert sum('"code": str' in fmt for _, fmt, _ in calls) == 2      # the items changed
    run2, calls2 = scenario_run(sort_run, monkeypatch)
    run2._audit_doc(run2.sites[-1], run2.goal["done_when"])
    run2._audit_doc(run2.sites[-1], run2.goal["done_when"])
    assert sum('"code": str' in fmt for _, fmt, _ in calls2) == 2      # an error: written anew, with the last results
    assert "YOUR LAST SCENARIOS COULD NOT ALL RUN" in [t for _, f, t in calls2 if '"code": str' in f][1]


def test_a_failed_scenario_fails_its_item_and_an_error_decides_nothing(sort_run):
    run = sort_run[0]()
    run.goal = {"statement": "x", "done_when": list(ITEMS)}
    rows = [{"id": f"F-{i}", "item": i, "criterion": c, "verdict": "PASS", "pass": True, "note": "ok"} for i, c in enumerate(ITEMS, 1)]
    run._scenario_gate(rows, [{"name": "scenario_1_adds", "item": 1, "result": "failed", "detail": "2 + 2 should be 4, got 0"},
                              {"name": "scenario_2_breaks", "item": 2, "result": "error", "detail": "KeyError"}])
    assert rows[0]["verdict"] == "NEEDS_REVISION" and not rows[0]["pass"] and "should be 4, got 0" in rows[0]["note"]
    assert rows[1]["verdict"] == "PASS" and rows[1]["pass"]


def test_mock_runs_and_forms_without_a_test_runner_write_no_scenarios(sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, {"calc.py": CALC}, monkeypatch, items=ITEMS)
    calls = seen(run, monkeypatch)
    _, extra = run._audit_doc(run.sites[-1], run.goal["done_when"])
    assert len(calls) == 1 and "scenarios" not in extra and "YOUR OWN SCENARIOS" not in calls[0][2]


# ---- the charter: a program's items say what it does ------------------------------------------------------------------------
def test_a_charter_of_mostly_file_items_is_refused_for_a_program(sort_run, j2ft, monkeypatch):
    monkeypatch.setattr(j2ft.llm, "MOCK", False)      # live runs only: the mock Identity writes file-exists checks
    run = sort_run[0]()
    files = [f"f{i}.py is in the folder" for i in range(4)]
    run.goal = {"statement": "x", "done_when": files + ["It sorts files."],
                "item_checks": {**{t: {"type": "file-exists", "target": f"f{i}.py", "expect": True} for i, t in enumerate(files)},
                                "It sorts files.": {"type": "test-passed", "target": "t.py", "expect": True}}}
    ok, why = run._stamp_check()
    assert not ok and "4 of the 5 done-when items ([1, 2, 3, 4]) are met by a file being there" in why
    run.goal["done_when"] = files[:2] + ["It sorts files."]      # two file items: allowed
    assert run._file_only_items(run.goal) == []


# ---- the real run: what its files hold, a database as its tables ----------------------------------------------------------
def test_file_view_shows_a_database_a_log_end_and_hides_secrets(tmp_path):
    con = sqlite3.connect(tmp_path / "state.sqlite")
    con.execute("CREATE TABLE threads (id TEXT, stage TEXT)")
    con.executemany("INSERT INTO threads VALUES (?, ?)", [(f"t{i}", "first-flag") for i in range(12)])
    con.commit()
    con.close()
    (tmp_path / "send_log.jsonl").write_text("".join(f'{{"n": {i}, "token": "s3cr3t-value"}}\n' for i in range(400)), encoding="utf-8")
    (tmp_path / "blob.bin").write_bytes(b"\x00\x01" * 50)
    view = probe.file_view(str(tmp_path), ["state.sqlite", "send_log.jsonl", "blob.bin", "gone.txt"],
                           redact=lambda t: t.replace("s3cr3t-value", "[redacted]"))
    assert "table threads (id, stage): 12 row(s)" in view and "('t0', 'first-flag')" in view and "'t11'" not in view
    assert '"n": 399' in view and '"n": 0,' not in view and "s3cr3t" not in view
    assert "not text, 100 bytes" in view and "--- gone.txt ---\nnot there" in view
    assert probe.file_view(str(tmp_path), []) == "none"
    assert len(probe.file_view(str(tmp_path), ["send_log.jsonl"] * 10, cap=5000)) < 5200


def test_audits_reply_budget_grows_with_its_rows():
    assert probe.reply_tokens(5) == 1600 and probe.reply_tokens(29) == 1600 + 120 * 19 and probe.reply_tokens(500) == 8000
