"""D549: the row of a builder tools call in `calls.jsonl` names the Claude session the call kept (`tools.session`), so the session feed can read it back.

`J2Run._tool_record` copies `session` from `llm.LAST_META` (the connector's tool record, `llm._ask`), and `_log_call` writes it with the rest of the record.
"""
import json
from pathlib import Path

from test_engine_patches import j2, make_run, mock_mode  # noqa: F401  (fixtures)

SESSION = "33333333-3333-4333-8333-333333333333"


def one_tools_call(j2, run, *, session):
    from sutra_app.engine import llm
    run._apply_output("website")
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True, exist_ok=True)
    tools = {"tools": ["Write"], "allow": ["Write"], "cwd": str(cwd), "root": str(run.dir), "usd": 1.0, "log_chars": 200, "max_files": 50, "max_bytes": 1_000_000}

    def mock():
        (cwd / "build.py").write_text("print('built')\n")
        llm.LAST_META["tool_calls"] = [{"n": 1, "name": "Write", "input": {"file_path": "build.py"}, "ok": True}]
        if session is not None:
            llm.LAST_META["session"] = session
        return json.dumps({"say": "built"})
    return run.call("identity", '{"say": str}', "build it", mock, tools=tools)


def test_the_call_row_records_the_session_the_connector_reported(j2, make_run):
    run = make_run()
    run.post("user", "go")
    one_tools_call(j2, run, session=SESSION)
    assert run.call_log[-1]["tools"]["session"] == SESSION and run.call_log[-1]["tools"]["cwd"] == "out"
    stored = json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[-1])
    assert stored["tools"]["session"] == SESSION, "calls.jsonl is what the session feed reads"


def test_a_call_that_reported_no_session_records_none(j2, make_run):
    run = make_run()
    run.post("user", "go")
    one_tools_call(j2, run, session=None)
    assert run.call_log[-1]["tools"]["session"] is None
