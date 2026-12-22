"""SUT-63 again (D603 review): a record key the engine writes is a key the library's closed models declare.

The records gate runs in log mode, so a key the model does not declare is a `record_warning` at every save, and no test that never runs the gate
sees it: D603 added `real_data_open` to the audit row, the model refused it, and the warning came back at every save of audits.json. Two things hold
it now: `engine_writes_only_declared_keys` (tests/engine/conftest.py, autouse) runs the gate over the audits.json the engine wrote in every test of this
folder and fails on a top-level key no model declares, and these tests prove that the net can fail and that the schema the library exports says the same.

D622 widens the net from audits.json to every file of the catalogue (`records.ROUTES`), a `.jsonl` file row by row. Its first run over the engine suite and a read of
the twelve real runs on one Mac found two more gaps of this kind: the call log's `usd_counted` and `usd_estimated` (dollar mode, 83 rows each) and a facts check's
`target` in a receipt, which is the list of facts (247 rows). Neither is gated live (calls.jsonl and receipts.jsonl are appended, not saved), so no warning showed.

Made-up data only; mock mode, no network, no model."""
import json
from pathlib import Path

import pytest

from test_engine_patches import BREW_LAB, j2, make_run, mock_mode, say   # noqa: F401  (fixtures)

from sutra_app.library import records
from sutra_app.library.evaluation import ResultEvaluation

ROW = {"cycle": 1, "version": 0, "results": [], "all_pass": False}
CALL = {"id": 1, "fn": "audit", "step": 7, "cycle": 1, "t": "2026-12-10T10:00:00", "seconds": 1.5, "chars": {"prompt": 10, "reply": 5}}
RECEIPT = {"atom": "W-1.a1", "check": "The facts are on the page", "type": "facts-present", "target": ["12 Main Street", "9 to 5"], "expect": True,
           "actual": True, "pass": True, "evidence": "both found", "attempt": 1, "of": 3, "t": "2026-12-10T10:00:00", "by": "code"}


def write_run(folder: Path, audits) -> Path:
    folder.mkdir(parents=True)
    (folder / "chat.jsonl").write_text("")
    (folder / "audits.json").write_text(json.dumps(audits))
    return folder


def test_the_audit_result_model_declares_the_key_the_engine_writes_for_an_item_that_needs_the_requesters_data():
    assert "real_data_open" in ResultEvaluation.model_fields, "D603: j2.py writes it on the audit row"
    records.check_record("audits.json", [{**ROW, "real_data_open": ["Item three, in its own words."]}])
    with pytest.raises(records.RecordRejected) as refused:
        records.check_record("audits.json", [{**ROW, "real_data_open": [""]}])
    assert "real_data_open" in refused.value.violations[0].path, "an empty item is no item: the same bounds as after_real_run"


def test_the_condition_row_declares_from_charter_which_code_sets_where_the_charter_decides_a_condition():
    """Found by the net on its first run over tests/engine: P29's `from_charter` (D431) was written on audit conditions since 0.16 and no model declared it."""
    records.check_record("audits.json", [{**ROW, "conditions": [{"id": "C1", "text": "t", "check": "charter-files-present", "met": False,
                                                                 "evidence": "the charter lists no files", "from_charter": True}]}])
    with pytest.raises(records.RecordRejected):
        records.check_record("audits.json", [{**ROW, "conditions": [{"id": "C1", "text": "t", "check": "x", "met": False, "evidence": "e", "source": "s"}]}])


def test_the_exported_schema_says_so_too():
    schema = json.loads((Path(__file__).resolve().parents[2] / "docs" / "schemas" / "evaluation.v1.json").read_text(encoding="utf-8"))
    assert any("real_data_open" in json.dumps(v) for v in [schema]), "docs/schemas is regenerated: `python -m sutra_app.library.export`"


@pytest.mark.writes_undeclared_keys
def test_the_net_names_a_key_no_model_declares_and_passes_one_it_does(tmp_path, run_folder_undeclared_keys):
    """The net can fail: an audit row with a key nobody declared is found, by file and path; the declared one is not."""
    bad = write_run(tmp_path / "bad", [{**ROW, "real_data_open": ["x"], "a_key_nobody_declared": 1}])
    assert run_folder_undeclared_keys(bad) == ["audits.json: 0.result.a_key_nobody_declared"]
    ok = write_run(tmp_path / "ok", [{**ROW, "real_data_open": ["x"]}])
    assert run_folder_undeclared_keys(ok) == []


def test_the_net_looks_at_what_the_engine_saved_not_at_values_a_test_made_by_hand(tmp_path, run_folder_undeclared_keys):
    """A record with a missing field is a hand-made fixture, not a missing declaration: only `extra_forbidden` counts."""
    folder = write_run(tmp_path / "hand", [{"cycle": 1}])
    assert run_folder_undeclared_keys(folder) == []


@pytest.mark.writes_undeclared_keys
def test_a_test_may_say_it_writes_an_undeclared_key_on_purpose(tmp_path):
    """The marker is the one way out (the autouse fixture is skipped); nothing in the engine suite needs it."""
    write_run(tmp_path / "run", [{**ROW, "unknown_on_purpose": 1}])


# ---- D622: every catalogued file, row by row -------------------------------------------------------------------------------------------------
def write_lines(folder: Path, name: str, rows) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "chat.jsonl").write_text("")
    (folder / name).write_text("\n".join(json.dumps(r) for r in rows) + "\n")
    return folder


def test_the_call_log_declares_the_dollar_keys_the_engine_writes_in_dollar_mode_and_the_receipt_declares_a_list_of_facts():
    records.check_record("calls.jsonl", {**CALL, "usd": 0.1, "usd_counted": 0.1, "usd_estimated": True})
    records.check_record("calls.jsonl", {**CALL, "usd_counted": 0.25})
    records.check_record("receipts.jsonl", RECEIPT)
    records.check_record("receipts.jsonl", {**RECEIPT, "target": "index.html"})
    for bad in ({**RECEIPT, "target": [1, 2]}, {**RECEIPT, "target": {"a": "b"}}):
        with pytest.raises(records.RecordRejected):
            records.check_record("receipts.jsonl", bad)
    with pytest.raises(records.RecordRejected):
        records.check_record("calls.jsonl", {**CALL, "usd_counted": -1})


@pytest.mark.writes_undeclared_keys
def test_the_net_reads_a_jsonl_file_row_by_row_and_names_the_row(tmp_path, run_folder_undeclared_keys):
    folder = write_lines(tmp_path / "calls", "calls.jsonl", [CALL, {**CALL, "id": 2, "a_key_nobody_declared": 1}, {**CALL, "id": 3, "usd_counted": 0.5}])
    assert run_folder_undeclared_keys(folder) == ["calls.jsonl: 1.a_key_nobody_declared"]
    receipts = write_lines(tmp_path / "receipts", "receipts.jsonl", [RECEIPT, {**RECEIPT, "another_key": 1}])
    assert run_folder_undeclared_keys(receipts) == ["receipts.jsonl: 1.another_key"]
    clean = write_lines(tmp_path / "clean", "calls.jsonl", [{**CALL, "usd": 0.1, "usd_counted": 0.1, "usd_estimated": True}])
    assert run_folder_undeclared_keys(clean) == []


@pytest.mark.writes_undeclared_keys
def test_the_net_reads_every_file_the_catalogue_names_and_leaves_a_copied_run_alone(tmp_path, run_folder_undeclared_keys):
    folder = tmp_path / "run"
    (folder / "site").mkdir(parents=True)
    (folder / "upstream" / "earlier").mkdir(parents=True)
    (folder / "chat.jsonl").write_text("")
    (folder / "style.json").write_text(json.dumps({"anything": "run_file.object is open JSON"}))
    (folder / "conflicts.json").write_text(json.dumps([{"nobody_declared_this": 1}]))
    (folder / "upstream" / "earlier" / "audits.json").write_text(json.dumps([{**ROW, "a_key_of_the_prototype": 1}]))      # a copy of another run: not the engine's writing
    found = run_folder_undeclared_keys(folder)
    assert found and all(line.startswith("conflicts.json: 0.") for line in found), found


def refused_by_the_library(folder: Path, gated_files) -> tuple[int, list]:
    """(how many records were checked, those the library refuses with every violation code) over every catalogued file of a run folder, a `.jsonl` file row by row."""
    refused, checked = [], 0
    for name in gated_files(folder):
        if records.route_for(name) is None:
            continue
        text = (folder / name).read_text(encoding="utf-8")
        rows = [json.loads(line) for line in text.splitlines() if line.strip()] if name.endswith(".jsonl") else [json.loads(text)]
        for index, data in enumerate(rows):
            checked += 1
            try:
                records.check_record(name, data)
            except records.RecordRejected as why:
                refused.append((name, index, [(v.path, v.code) for v in why.violations[:3]]))
    return checked, refused


def test_a_whole_mock_run_writes_nothing_the_library_refuses_in_any_catalogued_file(j2, make_run, run_folder_gated_files):
    """Not only a missing declaration (`extra_forbidden`): the whole folder of one mock run, every catalogued file and every row, passes the gate."""
    run = make_run()
    say(run, BREW_LAB)
    checked, refused = refused_by_the_library(Path(run.dir), run_folder_gated_files)
    assert checked > 100 and not refused, refused


def test_a_dollar_mode_run_that_asks_the_limit_question_and_one_that_ends_write_nothing_the_library_refuses(tmp_path, llm_reset, run_folder_gated_files):
    """The dollar flow writes `usd_*` on the call log and `usd` on the summary and a limit question with `budget`: a run that ends, and one that stops at its limit and asks."""
    from test_engine_patches import fresh_j2
    llm_reset.configure(mock=True)
    with fresh_j2(tmp_path / "ample", J2_USD_BUDGET="10000") as j2:
        whole = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261104-100001-7f3a")
        say(whole, BREW_LAB)
        total = whole.usd_used
    assert whole.outcome.startswith("Done") and total > 0
    with fresh_j2(tmp_path / "tight", J2_USD_BUDGET=f"{round(total * 0.5, 2)}") as j2:
        asked = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261104-100002-7f3a")
        say(asked, BREW_LAB)
    assert asked.paused and asked.paused["kind"] == "limit"
    for run in (whole, asked):
        checked, refused = refused_by_the_library(Path(run.dir), run_folder_gated_files)
        assert checked > 30 and not refused, refused      # D794: the folder run that stops at its limit writes about 40 records


def test_a_question_declares_the_credits_each_option_adds_which_the_engine_writes_in_dollar_mode():
    """Found by the net in tests/engine/test_engine_usd_flow.py (the ruling question): `user_question.budget` on a conflict, the list of credits that picking each option adds."""
    from sutra_app.library.goal import Question
    assert Question.model_validate({"question": "Add $2?", "options": ["Add $2", "No"], "budget": [40, 0]}).budget == [40, 0]
    assert Question.model_validate({"question": "Which?", "options": ["a", "b"]}).budget is None
    with pytest.raises(Exception):
        Question.model_validate({"question": "Which?", "options": ["a"], "budget": [-1]})
