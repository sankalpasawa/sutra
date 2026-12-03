"""What a run recorded about the program it built (D475, engine/program_facts.py): made-up run folders only.

The library's Artifacts shelf groups a program's files by these facts. The point of every test here: the entry script and a test script are what the run's
own receipts name, never what a file is called."""
import json
import os

from sutra_app.engine import program_facts


def run_folder(tmp_path, receipts=(), snapshot=None, records=None):
    run = tmp_path / "j2-19990101-050000"
    (run / "made-up-program").mkdir(parents=True)
    (run / "receipts.jsonl").write_text("".join(json.dumps(r) + "\n" for r in receipts), encoding="utf-8")
    if snapshot is not None:
        (run / "snapshot.json").write_text(json.dumps(snapshot), encoding="utf-8")
    for name, record in (records or {}).items():
        (run / "run_output").mkdir(exist_ok=True)
        (run / "run_output" / name).write_text(json.dumps(record), encoding="utf-8")
    return str(run)


def real_run(**over):
    row = {"type": "real_run", "workflow": "W-5", "id": "rr-W-5-1", "command": ["python3", "-B", "start_here.py", "--out", "result.json"], "folder": "/made/up/folder",
           "settings": {"MADE_UP_MODE": "x"}, "secret_files": {"MADE_UP_KEY_FILE": "/made/up/key"}, "ran": True, "exit": 0, "t": "1999-01-01T05:00:00",
           "sha256": {"start_here.py": "0" * 64}, "run_output": "run_output/rr-W-5-1.json"}
    return {**row, **over}


def test_the_entry_script_is_the_built_file_the_real_runs_command_names(tmp_path):
    run = run_folder(tmp_path, [real_run()], records={"rr-W-5-1.json": {"status": "passed"}})
    got = program_facts.facts(run, "made-up-program")
    assert got["entry"] == ["start_here.py"] and got["entry_from"] == "real run"                    # not "-B", not "--out", not result.json: only the file code recorded as built
    assert got["command"] == ["python3", "-B", "start_here.py", "--out", "result.json"] and got["folder"] == "folder", "outside the project and the home folder: its name alone"
    assert got["real_run"] == {"id": "rr-W-5-1", "workflow": "W-5", "ran": True, "exit": 0, "status": "passed", "time": "1999-01-01T05:00:00"} and got["real_runs"] == 1


def test_only_the_names_of_what_the_run_was_given_leave_never_a_value_or_a_path(tmp_path):
    got = program_facts.facts(run_folder(tmp_path, [real_run()]), "made-up-program")
    assert got["given"] == ["MADE_UP_KEY_FILE", "MADE_UP_MODE"]
    assert "/made/up/key" not in json.dumps(got) and '"x"' not in json.dumps(got)


def test_a_file_is_not_the_entry_or_a_test_because_of_its_name(tmp_path):
    """main.py and test_everything.py are in no receipt: nothing here calls them the entry or a test. The run's own facts name other files."""
    receipts = [real_run(command=["python3", "tool_b.py"], sha256={"tool_b.py": "1" * 64}),
                {"type": "test-passed", "target": "checks.py", "pass": True, "evidence": "python3 checks.py exited 0 in the sandbox (OK)", "t": "1999-01-01T04:59:00"}]
    got = program_facts.facts(run_folder(tmp_path, receipts), "made-up-program")
    assert got["entry"] == ["tool_b.py"] and [t["file"] for t in got["tests"]] == ["checks.py"]
    assert "main.py" not in json.dumps(got) and "test_everything.py" not in json.dumps(got)


def test_the_last_real_run_and_the_last_receipt_of_each_test_are_the_ones_shown(tmp_path):
    receipts = [real_run(id="rr-W-5-1", t="1999-01-01T05:00:00"),
                {"type": "test-passed", "target": "./checks.py", "pass": False, "evidence": "exited 1", "t": "1999-01-01T04:00:00"},
                {"type": "test-passed", "target": "made-up-program/checks.py", "pass": True, "evidence": "e" * 500, "t": "1999-01-01T04:30:00"},
                {"type": "test-passed", "target": "more/other_checks.py", "pass": False, "evidence": "exited 2", "t": "1999-01-01T04:40:00"},
                real_run(id="rr-W-9-1", workflow="W-9", command=["python3", "later.py"], sha256={"later.py": "2" * 64}, exit=3, t="1999-01-01T06:00:00", run_output=None)]
    got = program_facts.facts(run_folder(tmp_path, receipts), "made-up-program")
    assert got["entry"] == ["later.py"] and got["real_runs"] == 2
    assert got["real_run"] == {"id": "rr-W-9-1", "workflow": "W-9", "ran": True, "exit": 3, "status": "failed", "time": "1999-01-01T06:00:00"}
    assert [(t["file"], t["pass"], t["time"]) for t in got["tests"]] == [("checks.py", True, "1999-01-01T04:30:00"), ("more/other_checks.py", False, "1999-01-01T04:40:00")]
    assert len(got["tests"][0]["evidence"]) == program_facts.EVIDENCE_MAX


def test_how_a_real_run_ended_is_its_records_word_else_the_receipts(tmp_path):
    for record, row, said in (({"status": "partial"}, {}, "partial"), ({"status": "not_judged"}, {}, "not_judged"), ({"status": "made up"}, {}, "ran"), (None, {}, "ran"),
                              (None, {"exit": 2}, "failed"), (None, {"ran": False, "exit": None}, "not run")):
        run = run_folder(tmp_path / said.replace(" ", "-") / str(len(str(record))), [real_run(**row)], records={"rr-W-5-1.json": record} if record else None)
        assert program_facts.facts(run, "made-up-program")["real_run"]["status"] == said, (record, row)
    outside = run_folder(tmp_path / "x", [real_run(run_output="run_output/../../elsewhere.json")])
    assert program_facts.facts(outside, "made-up-program")["real_run"]["status"] == "ran"          # a link that leaves the folder is not read


def test_without_a_real_run_the_types_entry_file_is_used_when_it_names_one_file(tmp_path):
    snap = {"output": "made_up_program", "test_runner": ["python3", "{target}"], "types": {"made_up_program": {"form": "agent", "entry_file": "made-up-program/app.py"}}}
    got = program_facts.facts(run_folder(tmp_path / "a", [], snapshot=snap), "made-up-program")
    assert got["entry"] == ["app.py"] and got["entry_from"] == "type" and got["command"] is None and got["real_run"] is None and got["test_runner"] == ["python3", "{target}"]
    glob = {**snap, "types": {"made_up_program": {"form": "agent", "entry_file": "made-up-program/*"}}}
    assert program_facts.facts(run_folder(tmp_path / "b", [], snapshot=glob), "made-up-program")["entry"] == []          # a pattern names no file
    assert program_facts.facts(run_folder(tmp_path / "c", []), "made-up-program") == {
        "entry": [], "entry_from": None, "command": None, "folder": None, "given": [], "real_run": None, "real_runs": 0, "tests": [], "test_runner": None}


def test_a_path_that_leaves_the_programs_folder_is_never_a_script(tmp_path):
    receipts = [real_run(command=["python3", "../other/tool.py", "/abs/tool.py"], sha256={"../other/tool.py": "3" * 64, "/abs/tool.py": "4" * 64}),
                {"type": "test-passed", "target": "../checks.py", "pass": True, "t": "1999-01-01T04:00:00"}, {"type": "test-passed", "target": "a\\b.py", "pass": True}]
    got = program_facts.facts(run_folder(tmp_path, receipts), "made-up-program")
    assert got["entry"] == [] and got["tests"] == []


def test_damaged_or_missing_records_leave_their_part_empty_and_never_raise(tmp_path):
    run = run_folder(tmp_path / "a", [])
    with open(run + "/receipts.jsonl", "w", encoding="utf-8") as f:
        f.write('not json\n[1, 2]\n{"type": "real_run", "command": "not a list", "sha256": [1], "settings": 7}\n{"type": "test-passed", "target": 5}\n')
    with open(run + "/snapshot.json", "w", encoding="utf-8") as f:
        f.write("{broken")
    got = program_facts.facts(run, "made-up-program")
    assert got["entry"] == [] and got["command"] is None and got["given"] == [] and got["tests"] == [] and got["real_runs"] == 1
    assert program_facts.facts(str(tmp_path / "no-such-run"), "made-up-program") is None and program_facts.facts("", "x") is None


# ---- names only in the view (D480): the shown command and the shown folder ------------------------------------------------
def test_the_shown_command_names_a_secret_file_and_a_setting_and_never_shows_an_absolute_path(tmp_path):
    row = real_run(folder="/made/up/work/out",
                   command=["/made/up/tools/bin/python3", "-B", "start_here.py", "--key", "/made/up/keys/made_up_key.json", "--mode=made-up-mode", "--log=/made/up/logs/run.log",
                            "/made/up/work/out/data/in.csv", "~/made-up/notes.txt", "relative/dir/file.txt", "--count", "3", "/made/up/work/out"],
                   settings={"MADE_UP_MODE": "made-up-mode", "MADE_UP_SHORT": "3"}, secret_files={"MADE_UP_KEY_FILE": "/made/up/keys/made_up_key.json"},
                   sha256={"start_here.py": "0" * 64})
    got = program_facts.facts(run_folder(tmp_path, [row]), "made-up-program")
    assert got["command"] == ["python3", "-B", "start_here.py", "--key", "<MADE_UP_KEY_FILE>", "--mode=<MADE_UP_MODE>", "--log=run.log",
                              "data/in.csv", "notes.txt", "relative/dir/file.txt", "--count", "3", "out"]
    assert got["entry"] == ["start_here.py"], "the entry is still read from the command as it was recorded"
    shown = json.dumps(got)
    assert "/made/up" not in shown and "made_up_key.json" not in shown and "made-up-mode" not in shown
    with open(os.path.join(run_folder_of(tmp_path), "receipts.jsonl"), encoding="utf-8") as f:
        assert "/made/up/keys/made_up_key.json" in f.read(), "the record on disk is as it was"


def run_folder_of(tmp_path):
    return next(str(p) for p in tmp_path.rglob("receipts.jsonl")).rsplit(os.sep, 1)[0]


def test_shown_command_alone():
    assert program_facts.shown_command(None) is None and program_facts.shown_command("python3 x.py") is None
    assert program_facts.shown_command(["python3", 5, "/"]) == ["python3", "5", "."]
    assert program_facts.shown_command(["a=/x/y", "-o=/x/y"], None, {"N": 7}, [1]) == ["a=/x/y", "-o=y"], "only a flag is split at its equals sign"


def test_the_shown_folder_is_relative_to_the_project_else_under_the_home_sign_else_a_name(tmp_path):
    project, home = str(tmp_path / "data" / "teams" / "web"), str(tmp_path)
    shown = program_facts.shown_folder
    assert shown(os.path.join(project, "work", "out"), project, home) == os.path.join("work", "out")
    assert shown(project, project, home) == "."
    assert shown(str(tmp_path / "made-up-demo" / "out"), project, home) == "~/made-up-demo/out"
    assert shown(home, project, home) == "~"
    assert shown("/made/up/elsewhere/out", project, home) == "out"
    assert shown(project + "-other/out", project, home) == "~/data/teams/web-other/out", "a folder whose name only starts like the project's is not inside it"
    assert shown("relative/out", project, home) == "relative/out" and shown("../out", project, home) is None
    assert shown(None, project, home) is None and shown("", project, home) is None and shown(7, project, home) is None


def test_facts_shows_the_folder_relative_to_the_project_it_is_given(tmp_path):
    project = str(tmp_path / "team")
    run = run_folder(tmp_path / "team" / "runs", [real_run(folder=os.path.join(project, "work", "made-up-program"))])
    got = program_facts.facts(run, "made-up-program", project=project, home=str(tmp_path))
    assert got["folder"] == os.path.join("work", "made-up-program")
    assert program_facts.facts(run, "made-up-program", project=str(tmp_path / "another"), home=str(tmp_path))["folder"] == "~/team/work/made-up-program"
