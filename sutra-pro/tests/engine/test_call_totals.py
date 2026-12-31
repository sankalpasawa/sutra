"""The small values of a saved run's calls (`call_totals`): what the Map says does not change, and the file is parsed once per version."""
import json

from sutra_app.engine import call_totals, j2_map


def _write(d, rows):
    (d / "calls.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")


CALLS = [{"id": 1, "fn": "identity", "seconds": 2.5, "tokens": {"input": 10, "output": 3}, "prompt": "long", "raw": "words", "system": "s"},
         {"id": 2, "fn": "identity", "tokens": None}, {"id": 3, "fn": "W-1", "seconds": 1}]


def test_the_functions_of_the_map_are_the_same_as_from_the_whole_rows(tmp_path):
    _write(tmp_path, CALLS)
    whole = j2_map._functions([], j2_map._jsonl(str(tmp_path), "calls.jsonl"), None, False, [])
    assert j2_map._functions([], call_totals.rows(str(tmp_path)), None, False, []) == whole
    assert next(n for n in whole if n["id"] == "fn:identity")["calls"] == 2


def test_no_words_are_kept_and_the_file_is_parsed_once_until_it_changes(tmp_path, monkeypatch):
    _write(tmp_path, CALLS)
    parsed, real = [], json.loads
    monkeypatch.setattr(call_totals.json, "loads", lambda x: parsed.append(1) or real(x))
    first = call_totals.rows(str(tmp_path))
    assert call_totals.rows(str(tmp_path)) is first and len(parsed) == 3
    assert {k for r in first for k in r} == {"fn", "seconds", "tokens"}
    _write(tmp_path, [*CALLS, {"id": 4, "fn": "audit"}])
    assert [r["fn"] for r in call_totals.rows(str(tmp_path))] == ["identity", "identity", "W-1", "audit"]


def test_a_missing_or_broken_file_says_nothing_as_before(tmp_path):
    assert not call_totals.rows(str(tmp_path)) and j2_map._jsonl(str(tmp_path), "calls.jsonl") == []
    (tmp_path / "calls.jsonl").write_text('{"fn": "audit"}\n{"fn": "au', encoding="utf-8")
    assert not call_totals.rows(str(tmp_path)) and j2_map._jsonl(str(tmp_path), "calls.jsonl") == []
