"""The record code keeps of a real run (`engine/runout.py`; patch P49, D464). Every file here is made up in a temp folder."""
import json
import os

import pytest

from sutra_app.engine import runout

FORBIDDEN = {"code", "approved", "answer_msg", "dry_run", "offline"}      # the keys D452 removed: never in a new row or record
SECRET = "made-up-secret-value-123"


def _redact(text):
    return text.replace(SECRET, "[redacted]")


def _run(tmp_path, write, *, expect=None, exit_code=0, stdout="", stderr="", pre=None, wid="W-1"):
    """One made-up real run: `pre` files are there before, `write(folder)` is what the command did. Returns (run folder,
    work folder, the row's new keys, the record)."""
    run_dir, folder = tmp_path / "run", tmp_path / "work"
    run_dir.mkdir(exist_ok=True)
    folder.mkdir(exist_ok=True)
    for name, data in (pre or {}).items():
        (folder / name).write_bytes(data)
    before = runout.snapshot(str(folder))
    write(folder)
    after = runout.snapshot(str(folder))
    rr = {"command": ["python3", "tool.py"], "folder": str(folder), "expect": expect or {"created": [], "changed": [], "deleted": []}}
    keys = runout.record(str(run_dir), wid, rr, {"ran": True, "exit": exit_code}, {"stdout": stdout, "stderr": stderr}, before, after,
                         "2026-01-01T10:00:00", "2026-01-01T10:00:02", redact=_redact)
    rec = json.loads((run_dir / keys["run_output"]).read_text(encoding="utf-8"))
    return run_dir, folder, keys, rec


def test_a_passed_run_with_a_markdown_result_keeps_the_record_and_a_whole_copy(tmp_path):
    body = "# Weekly notes\n\nThree items.\n"
    run_dir, _, keys, rec = _run(tmp_path, lambda f: (f / "notes.md").write_text(body, encoding="utf-8"),
                                 expect={"created": ["notes.md"], "changed": [], "deleted": []}, stdout="wrote notes.md\n")
    assert keys == {"id": "rr-W-1-1", "run_output": "run_output/rr-W-1-1.json", "result": "notes.md", "created": ["notes.md"],
                    "changed": [], "deleted": [], "files_truncated": False}
    main = rec["main_result"]
    assert (main["path"], main["exists"], main["size"], main["text"], main["copied"], main["redacted"]) == ("notes.md", True, len(body), True, True, False)
    assert main["copy"] == "run_output/rr-W-1-1/result/notes.md"
    assert (run_dir / main["copy"]).read_text(encoding="utf-8") == body
    assert rec["schema"] == "run-output/1" and rec["exit"] == 0 and rec["status"] == "passed" and rec["timed_out"] is False
    assert rec["command"] == ["python3", "tool.py"] and rec["started_at"] < rec["ended_at"]
    assert rec["stdout"] == {"tail": "wrote notes.md", "lines_total": 1, "truncated": False}
    assert rec["files"]["created"][0]["sha256"] == main["sha256"] and rec["limits"] == runout.limits()


def test_a_failed_run_has_a_record_what_it_created_and_no_result(tmp_path):
    run_dir, _, keys, rec = _run(tmp_path, lambda f: (f / "half.txt").write_text("partly", encoding="utf-8"),
                                 expect={"created": ["half.txt"], "changed": [], "deleted": []}, exit_code=1,
                                 stderr="Traceback\nValueError: made-up failure\n")
    assert keys["result"] == "" and keys["created"] == ["half.txt"] and keys["run_output"] == "run_output/rr-W-1-1.json"
    assert rec["main_result"] is None and rec["exit"] == 1 and rec["status"] == "failed"
    assert rec["stderr"]["tail"].endswith("ValueError: made-up failure") and rec["results"] == ["half.txt"]
    assert not (run_dir / "run_output" / "rr-W-1-1").exists(), "nothing is copied for a failed run"
    status, text = runout.code_summary(rec)
    assert status == "failed" and "failed" in text and "exit code 1" in text and "ValueError: made-up failure" in text
    assert "1 file created" in text and 1 <= len(text.splitlines()) <= 5


def test_a_run_stopped_at_the_time_limit_is_failed(tmp_path):
    _, _, keys, rec = _run(tmp_path, lambda f: None, exit_code=None)
    assert keys["result"] == "" and rec["timed_out"] is True and rec["status"] == "failed"
    assert "time limit" in runout.code_summary(rec)[1]


def test_a_result_over_64_kb_is_kept_whole(tmp_path):
    body = "".join(f"line {i:06d} of a made-up report\n" for i in range(4000))      # about 124 KB
    assert len(body) > 65536
    run_dir, _, keys, rec = _run(tmp_path, lambda f: (f / "report.txt").write_text(body, encoding="utf-8"),
                                 expect={"created": ["*.txt"], "changed": [], "deleted": []})
    assert keys["result"] == "report.txt" and rec["main_result"]["copied"] is True
    assert (run_dir / rec["main_result"]["copy"]).read_text(encoding="utf-8") == body


def test_a_result_over_5_mb_is_recorded_and_not_copied(tmp_path):
    cap = runout.limits()["copy_cap_bytes"]
    run_dir, _, keys, rec = _run(tmp_path, lambda f: (f / "big.csv").write_bytes(b"a,b\n" + b"1,2\n" * ((cap // 4) + 10)),
                                 expect={"created": ["big.csv"], "changed": [], "deleted": []})
    main = rec["main_result"]
    assert keys["result"] == "big.csv" and main["size"] > cap and len(main["sha256"]) == 64
    assert main["copied"] is False and main["copy"] is None and "not copied" in main["note"]
    assert not (run_dir / "run_output" / "rr-W-1-1").exists()
    assert runout.chunk(str(run_dir), "rr-W-1-1") is None
    assert "not copied" in runout.code_summary(rec)[1]


def test_several_created_files_one_named_by_expect_is_the_result(tmp_path):
    def write(f):
        (f / "out.md").write_text("# Out\n", encoding="utf-8")
        (f / "debug.log").write_text("x\n", encoding="utf-8")
    _, _, keys, rec = _run(tmp_path, write, expect={"created": ["out.md"], "changed": [], "deleted": []})
    assert keys["result"] == "out.md" and keys["created"] == ["debug.log", "out.md"] and rec["results"] == ["out.md"]


def test_several_created_files_named_by_expect_are_listed_and_none_is_picked(tmp_path):
    def write(f):
        (f / "a.md").write_text("A\n", encoding="utf-8")
        (f / "b.json").write_text("{}\n", encoding="utf-8")
    run_dir, _, keys, rec = _run(tmp_path, write, expect={"created": ["a.md", "b.json"], "changed": [], "deleted": []})
    assert keys["result"] == "" and rec["main_result"] is None and rec["results"] == ["a.md", "b.json"]
    assert not (run_dir / "run_output" / "rr-W-1-1").exists()
    assert "none is marked as the result" in runout.code_summary(rec)[1]


def test_created_files_without_expect_give_no_result(tmp_path):
    _, _, keys, rec = _run(tmp_path, lambda f: (f / "x.txt").write_text("x", encoding="utf-8"), expect={})
    assert keys["result"] == "" and rec["results"] == [] and keys["created"] == ["x.txt"]


def test_changed_and_deleted_files_are_recorded_before_and_after(tmp_path):
    def write(f):
        (f / "keep.txt").write_text("new", encoding="utf-8")
        (f / "gone.txt").unlink()
    _, _, keys, rec = _run(tmp_path, write, pre={"keep.txt": b"old", "gone.txt": b"bye"})
    assert (keys["changed"], keys["deleted"], keys["created"]) == (["keep.txt"], ["gone.txt"], [])
    ch = rec["files"]["changed"][0]
    assert ch["before"]["size"] == 3 and ch["after"]["size"] == 3 and ch["before"]["sha256"] != ch["after"]["sha256"]


def test_no_forbidden_key_in_the_row_keys_or_the_record(tmp_path):
    _, _, keys, rec = _run(tmp_path, lambda f: (f / "r.txt").write_text("r", encoding="utf-8"),
                           expect={"created": ["r.txt"], "changed": [], "deleted": []})
    assert not FORBIDDEN & set(keys) and not FORBIDDEN & set(rec)


def test_the_redactor_runs_over_the_copy_the_tails_and_the_command(tmp_path):
    run_dir, folder, _, rec = _run(tmp_path, lambda f: (f / "r.txt").write_text(f"token {SECRET} end\n", encoding="utf-8"),
                                   expect={"created": ["r.txt"], "changed": [], "deleted": []},
                                   stdout=f"using {SECRET}\n", stderr=f"warn {SECRET}\n")
    copy = (run_dir / rec["main_result"]["copy"]).read_text(encoding="utf-8")
    assert copy == "token [redacted] end\n" and rec["main_result"]["redacted"] is True
    assert SECRET not in json.dumps(rec) and SECRET not in copy
    assert rec["main_result"]["sha256"] == runout._sha(str(folder / "r.txt")), "the checksum is the original file's"


def test_the_redactor_hides_the_contents_of_the_plans_secret_files(tmp_path):
    key = tmp_path / "made-up.key"
    key.write_text(SECRET + "\n", encoding="utf-8")
    hide = runout.redactor({"secret_files": {"MADE_UP_FILE": str(key)}})
    assert hide(f"a {SECRET} b") == "a [redacted] b"


def test_a_result_that_is_not_text_is_copied_as_it_is(tmp_path):
    data = b"\x89PNG\r\n\x1a\n\x00\x00made-up-bytes\x00\xff"
    run_dir, _, _, rec = _run(tmp_path, lambda f: (f / "chart.png").write_bytes(data),
                              expect={"created": ["chart.png"], "changed": [], "deleted": []})
    assert rec["main_result"]["text"] is False and (run_dir / rec["main_result"]["copy"]).read_bytes() == data
    got = runout.chunk(str(run_dir), "rr-W-1-1")
    assert got == {"bytes": data, "name": "chart.png", "size": len(data)}
    assert runout.preview(str(run_dir), rec) is None


def test_the_lists_stop_at_max_files_and_say_so(tmp_path, monkeypatch):
    monkeypatch.setitem(runout.config()["limits"], "max_files", 3)

    def write(f):
        for i in range(5):
            (f / f"f{i}.txt").write_text("x", encoding="utf-8")
    _, _, keys, rec = _run(tmp_path, write)
    assert keys["files_truncated"] is True and len(keys["created"]) == 3 and rec["files_truncated"] is True


def test_a_long_log_keeps_its_last_lines_and_the_count(tmp_path):
    out = "".join(f"step {i}\n" for i in range(1000))
    _, _, _, rec = _run(tmp_path, lambda f: None, stdout=out)
    assert rec["stdout"]["lines_total"] == 1000 and rec["stdout"]["truncated"] is True
    assert rec["stdout"]["tail"].splitlines()[0] == "step 800" and rec["stdout"]["tail"].splitlines()[-1] == "step 999"


def test_a_second_run_of_the_workflow_gets_the_next_id(tmp_path):
    _run(tmp_path, lambda f: (f / "one.txt").write_text("1", encoding="utf-8"))
    _, _, keys, _ = _run(tmp_path, lambda f: (f / "two.txt").write_text("2", encoding="utf-8"))
    assert keys["id"] == "rr-W-1-2" and keys["run_output"] == "run_output/rr-W-1-2.json"


def test_finish_writes_status_mismatch_and_summary(tmp_path):
    run_dir, _, keys, _ = _run(tmp_path, lambda f: (f / "r.txt").write_text("r", encoding="utf-8"),
                               expect={"created": ["r.txt"], "changed": [], "deleted": []})
    rec = runout.finish(str(run_dir), keys["run_output"], "partial", "line one\nline two", "audit", "created: unexpected z.txt")
    assert rec["status"] == "partial" and rec["expect_mismatch"] == "created: unexpected z.txt"
    assert rec["summary"]["text"] == "line one\nline two" and rec["summary"]["by"] == "audit" and rec["summary"]["at"]
    assert runout.load(str(run_dir), "rr-W-1-1") == rec


def test_code_summary_says_partial_when_the_run_did_not_do_what_the_plan_said(tmp_path):
    _, _, _, rec = _run(tmp_path, lambda f: (f / "r.txt").write_text("r", encoding="utf-8"),
                        expect={"created": ["r.txt"], "changed": [], "deleted": []})
    status, text = runout.code_summary(rec, mismatch="created: unexpected z.txt")
    assert status == "partial" and "partial" in text and "unexpected z.txt" in text
    status, text = runout.code_summary(rec, unmet=["the made-up item was not shown"])
    assert status == "partial" and "partial" in text and "the made-up item was not shown" in text
    assert runout.code_summary(rec)[0] == "passed"


def test_chunks_of_a_text_result_never_cut_a_character(tmp_path):
    body = "é" * 3000 + "\n"      # two bytes a character
    run_dir, _, _, _ = _run(tmp_path, lambda f: (f / "r.txt").write_text(body, encoding="utf-8"),
                            expect={"created": ["r.txt"], "changed": [], "deleted": []})
    parts, offset = [], 0
    while True:
        got = runout.chunk(str(run_dir), "rr-W-1-1", offset, 1001)
        parts.append(got["text"])
        assert got["size"] == len(body.encode("utf-8")) and got["next"] - got["offset"] <= 1001
        if got["eof"]:
            break
        offset = got["next"]
    assert "".join(parts) == body and len(parts) > 5


def test_a_chunk_is_never_larger_than_the_limit(tmp_path):
    body = "x" * (runout.limits()["chunk_bytes"] * 2)
    run_dir, _, _, _ = _run(tmp_path, lambda f: (f / "r.txt").write_text(body, encoding="utf-8"),
                            expect={"created": ["r.txt"], "changed": [], "deleted": []})
    got = runout.chunk(str(run_dir), "rr-W-1-1", 0, 10 ** 9)
    assert len(got["text"]) == runout.limits()["chunk_bytes"] and got["eof"] is False


def test_preview_for_audit_is_the_first_part_of_a_text_result(tmp_path):
    body = "".join(f"row {i}\n" for i in range(10000))
    run_dir, _, _, rec = _run(tmp_path, lambda f: (f / "r.txt").write_text(body, encoding="utf-8"),
                              expect={"created": ["r.txt"], "changed": [], "deleted": []})
    got = runout.preview(str(run_dir), rec)
    assert got["whole"] is False and body.startswith(got["text"]) and len(got["text"]) == runout.limits()["audit_preview_bytes"]
    assert runout.preview(str(run_dir), rec, 10 ** 7) == {"text": body, "size": len(body), "whole": True}


@pytest.mark.parametrize("rid", ["", "../x", "rr-W-1-1/../../x", "W-1", None, "rr-W-1-999"])
def test_a_receipt_id_of_another_shape_or_unknown_is_never_served(tmp_path, rid):
    run_dir, _, _, _ = _run(tmp_path, lambda f: (f / "r.txt").write_text("r", encoding="utf-8"),
                            expect={"created": ["r.txt"], "changed": [], "deleted": []})
    assert runout.load(str(run_dir), rid) is None and runout.chunk(str(run_dir), rid) is None


def test_a_record_that_names_a_copy_outside_its_own_folder_is_not_served(tmp_path):
    run_dir, _, keys, rec = _run(tmp_path, lambda f: (f / "r.txt").write_text("r", encoding="utf-8"),
                                 expect={"created": ["r.txt"], "changed": [], "deleted": []})
    (run_dir / "task.json").write_text("{}", encoding="utf-8")
    rec["main_result"]["copy"] = "task.json"
    (run_dir / keys["run_output"]).write_text(json.dumps(rec), encoding="utf-8")
    assert runout.chunk(str(run_dir), "rr-W-1-1") is None


# ---- Open file and Show in folder -------------------------------------------------------------------------------------------
def _row(run_dir, folder, result, rid="rr-W-1-1"):
    with open(os.path.join(run_dir, "receipts.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps({"type": "real_run", "workflow": "W-1", "id": rid, "folder": str(folder), "result": result}) + "\n")


def _target(tmp_path, name, data=b"x", result=None, mode=None):
    run_dir, folder = tmp_path / "run", tmp_path / "work"
    run_dir.mkdir()
    folder.mkdir()
    if name:
        (folder / name).write_bytes(data)
        if mode is not None:
            os.chmod(folder / name, mode)
    _row(str(run_dir), folder, name if result is None else result)
    return str(run_dir), os.path.realpath(folder)


def test_open_and_show_in_folder_take_the_path_from_the_receipt_row(tmp_path):
    run_dir, folder = _target(tmp_path, "notes.md")
    assert runout.target(run_dir, "rr-W-1-1", "open", "darwin") == ["open", os.path.join(folder, "notes.md")]
    assert runout.target(run_dir, "rr-W-1-1", "folder", "darwin") == ["open", "-R", os.path.join(folder, "notes.md")]


def test_show_in_folder_without_a_result_opens_the_folder(tmp_path):
    run_dir, folder = _target(tmp_path, "", result="")
    assert runout.target(run_dir, "rr-W-1-1", "folder", "darwin") == ["open", folder]
    with pytest.raises(runout.Refused, match="no result file"):
        runout.target(run_dir, "rr-W-1-1", "open", "darwin")


@pytest.mark.parametrize("name, mode, said", [("tool.command", 0o644, "kind of file"), ("run.sh", 0o644, "kind of file"),
                                             ("page.terminal", 0o644, "kind of file"), ("noext", 0o644, "kind of file"),
                                             ("page.html", 0o644, "kind of file"), ("page.htm", 0o644, "kind of file"),
                                             ("drawing.svg", 0o644, "kind of file"),
                                             ("notes.md", 0o755, "run as a program")])
def test_open_refuses_what_is_not_on_the_list_or_may_be_executed(tmp_path, name, mode, said):
    run_dir, folder = _target(tmp_path, name, mode=mode)
    with pytest.raises(runout.Refused, match=said):
        runout.target(run_dir, "rr-W-1-1", "open", "darwin")
    assert runout.target(run_dir, "rr-W-1-1", "folder", "darwin") == ["open", "-R", os.path.join(folder, name)]


def test_open_refuses_a_folder_and_a_path_outside_the_folder(tmp_path):
    run_dir, folder = _target(tmp_path, "", result="sub.md")
    os.mkdir(os.path.join(folder, "sub.md"))
    with pytest.raises(runout.Refused, match="not a folder"):
        runout.target(run_dir, "rr-W-1-1", "open", "darwin")
    (tmp_path / "outside.md").write_text("x", encoding="utf-8")
    _row(run_dir, folder, "../outside.md", "rr-W-1-2")
    with pytest.raises(runout.Refused, match="not in its folder"):
        runout.target(run_dir, "rr-W-1-2", "open", "darwin")
    assert runout.target(run_dir, "rr-W-1-2", "folder", "darwin") == ["open", folder]
    os.symlink(str(tmp_path / "outside.md"), os.path.join(folder, "link.md"))
    _row(run_dir, folder, "link.md", "rr-W-1-3")
    with pytest.raises(runout.Refused, match="not in its folder"):
        runout.target(run_dir, "rr-W-1-3", "open", "darwin")


def test_on_windows_the_explorer_shows_and_opens_with_the_same_checks(tmp_path, monkeypatch):
    monkeypatch.setenv("SystemRoot", "C:\\Windows")
    explorer = "C:\\Windows\\explorer.exe"
    run_dir, folder = _target(tmp_path, "notes.md")
    note = os.path.join(folder, "notes.md")
    assert runout.target(run_dir, "rr-W-1-1", "folder", "win32") == [explorer, "/select,", note]
    assert runout.target(run_dir, "rr-W-1-1", "open", "win32") == [explorer, note]
    (tmp_path / "outside.md").write_text("x", encoding="utf-8")
    _row(run_dir, folder, "../outside.md", "rr-W-1-2")
    assert runout.target(run_dir, "rr-W-1-2", "folder", "win32") == [explorer, folder], "a result outside the folder: only the folder is shown"
    with pytest.raises(runout.Refused, match="not in its folder"):
        runout.target(run_dir, "rr-W-1-2", "open", "win32")
    for name in ("go.bat", "tool.exe", "page.html", "link.lnk"):
        with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
            f.write("made up")
        with pytest.raises(runout.Refused, match="kind of file|run as a program"):
            runout.file_command(os.path.join(folder, name), "open", "win32")


def test_open_refuses_an_unknown_run_a_missing_folder_and_another_computer(tmp_path):
    run_dir, folder = _target(tmp_path, "notes.md")
    with pytest.raises(runout.Refused, match="not on record"):
        runout.target(run_dir, "rr-W-9-1", "open", "darwin")
    with pytest.raises(runout.Refused, match="Mac and on Windows only"):
        runout.target(run_dir, "rr-W-1-1", "open", "linux")
    _row(run_dir, os.path.join(folder, "nowhere"), "notes.md", "rr-W-1-2")
    with pytest.raises(runout.Refused, match="not there any more"):
        runout.target(run_dir, "rr-W-1-2", "folder", "darwin")
    _row(run_dir, "relative/folder", "notes.md", "rr-W-1-3")
    with pytest.raises(runout.Refused, match="not there any more"):
        runout.target(run_dir, "rr-W-1-3", "folder", "darwin")


def test_the_open_list_is_data_and_holds_no_launcher(tmp_path):
    exts = runout.config()["open_extensions"]
    assert ".md" in exts and ".txt" in exts and all(e.startswith(".") and e == e.lower() for e in exts)
    assert not {".command", ".app", ".sh", ".terminal", ".webloc", ".inetloc", ".py", ".scpt", ".workflow", ".pkg", ".dmg"} & set(exts)
    assert not {".html", ".htm", ".svg", ".xhtml", ".js"} & set(exts), "nothing the browser would run a script from"


# ---- a repeated run: the result was already there and is written again ------------------------------------------------------
def test_a_repeated_run_that_rewrites_its_result_still_has_it_as_the_result(tmp_path):
    expect = {"created": ["digest.md"], "changed": [], "deleted": []}
    run_dir, _, first, rec1 = _run(tmp_path, lambda f: (f / "digest.md").write_text("# Made-up digest 1\n", encoding="utf-8"), expect=expect)
    assert (first["result"], first["created"], first["changed"]) == ("digest.md", ["digest.md"], [])
    _, _, second, rec2 = _run(tmp_path, lambda f: (f / "digest.md").write_text("# Made-up digest 2, longer\n", encoding="utf-8"), expect=expect)
    assert (second["id"], second["result"], second["created"], second["changed"]) == ("rr-W-1-2", "digest.md", [], ["digest.md"])
    assert rec2["results"] == ["digest.md"] and rec2["main_result"]["copied"] is True
    assert (run_dir / rec2["main_result"]["copy"]).read_text(encoding="utf-8") == "# Made-up digest 2, longer\n"
    assert (run_dir / rec1["main_result"]["copy"]).read_text(encoding="utf-8") == "# Made-up digest 1\n", "the first run's copy stays"
    assert "1 file changed" in runout.code_summary(rec2)[1]


def test_expect_is_checked_with_a_rewritten_planned_file_counted_as_created():
    expect = {"created": ["digest.md", "out/*.csv"], "changed": ["state.json"], "deleted": []}
    first = {"created": ["digest.md", "out/a.csv"], "changed": ["state.json"], "deleted": []}
    again = {"created": [], "changed": ["digest.md", "out/a.csv", "state.json"], "deleted": []}
    assert runout.as_planned(expect, first) == first
    assert runout.as_planned(expect, again) == first, "the second run reads as the first did"
    assert again == {"created": [], "changed": ["digest.md", "out/a.csv", "state.json"], "deleted": []}, "the real lists are not touched"
    assert runout.rewritten(expect, ["digest.md", "state.json", "other.txt"]) == ["digest.md"]
    assert runout.as_planned({}, again) == again and runout.as_planned(None, again) == again


def test_a_changed_file_the_plan_does_not_name_as_created_is_never_the_result(tmp_path):
    _, _, keys, rec = _run(tmp_path, lambda f: (f / "keep.txt").write_text("new", encoding="utf-8"), pre={"keep.txt": b"old"},
                           expect={"created": [], "changed": ["keep.txt"], "deleted": []})
    assert keys["result"] == "" and rec["results"] == []


def test_one_created_and_one_rewritten_planned_file_are_both_listed_and_none_is_picked(tmp_path):
    def write(f):
        (f / "a.md").write_text("new a", encoding="utf-8")
        (f / "b.md").write_text("b", encoding="utf-8")
    _, _, keys, rec = _run(tmp_path, write, pre={"a.md": b"old a"}, expect={"created": ["*.md"], "changed": [], "deleted": []})
    assert keys["result"] == "" and rec["results"] == ["a.md", "b.md"]


def test_d502_a_dry_runs_record_says_so_and_a_real_runs_record_does_not(tmp_path):
    _, _, keys, rec = _run(tmp_path, lambda f: (f / "notes.md").write_text("made up", encoding="utf-8"), expect={"created": ["notes.md"], "changed": [], "deleted": []})
    assert "dry_run" not in rec
    run_dir, folder = tmp_path / "run", tmp_path / "work"
    snap = runout.snapshot(str(folder))
    rr = {"command": ["python3", "tool.py", "--dry-run"], "folder": str(folder), "expect": {"created": [], "changed": [], "deleted": []}}
    dry = runout.record(str(run_dir), "W-1", rr, {"ran": True, "exit": 0}, {}, snap, snap, "2026-01-01T10:00:00", "2026-01-01T10:00:01", redact=_redact, dry_run=True)
    assert dry["id"] == "rr-W-1-2", "the same numbering as the real run's records"
    assert json.loads((run_dir / dry["run_output"]).read_text(encoding="utf-8"))["dry_run"] is True


def test_d502_open_file_and_show_in_folder_find_a_dry_runs_row_too(tmp_path):
    run_dir = tmp_path / "run"
    run_dir.mkdir()
    rows = [{"type": "real_run", "workflow": "W-1", "id": "rr-W-1-1"}, {"type": "real_data_dry_run", "workflow": "W-1", "id": "rr-W-1-2"},
            {"type": "send_dry_run", "workflow": "W-1", "id": "rr-W-1-3"}]
    (run_dir / "receipts.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    assert runout.row_of(str(run_dir), "rr-W-1-1")["type"] == "real_run" and runout.row_of(str(run_dir), "rr-W-1-2")["type"] == "real_data_dry_run"
    assert runout.row_of(str(run_dir), "rr-W-1-3") is None, "no other kind of row"
