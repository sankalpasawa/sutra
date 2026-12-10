"""SUT-63 again (D603 review): a record key the engine writes is a key the library's closed models declare.

The records gate runs in log mode, so a key the model does not declare is a `record_warning` at every save, and no test that never runs the gate
sees it: D603 added `real_data_open` to the audit row, the model refused it, and the warning came back at every save of audits.json. Two things hold
it now: `engine_writes_only_declared_keys` (tests/engine/conftest.py, autouse) runs the gate over the audits.json the engine wrote in every test of this
folder and fails on a top-level key no model declares, and these tests prove that the net can fail and that the schema the library exports says the same.

Made-up data only; mock mode, no network, no model."""
import json
from pathlib import Path

import pytest

from sutra_app.library import records
from sutra_app.library.evaluation import ResultEvaluation

ROW = {"cycle": 1, "version": 0, "results": [], "all_pass": False}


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
