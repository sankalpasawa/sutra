"""P127 (D604): the row of a builder tools call in `calls.jsonl` names what the program was really started with.

`J2Run._tool_record` reads the connector's report from `llm.LAST_META` (`allowed`, `offered`, `sandboxed`) and writes it into the row; `_log_call` stores the row. These tests run a
real `J2Run.call` with a scripted reply that leaves a fake report in `LAST_META`, then read the run's own row and `calls.jsonl`: no source text is read. When the connector reported
nothing the row makes no claim (None); it never writes J2's own request as the grant.
"""
import json
from pathlib import Path

from test_engine_patches import j2, make_run, mock_mode  # noqa: F401  (fixtures)

ASKED = ["Read", "Write", "Bash", "WebFetch", "WebFetch(domain:*)"]
GRANTED = ["Read", "Edit(./**)"]


def one_tools_call(run, report):
    """A builder tools call that asks for `ASKED`; the connector (`report`) says what it really started the program with."""
    from sutra_app.engine import llm
    run._apply_output("website")
    cwd = Path(run.dir) / "out"
    cwd.mkdir(parents=True, exist_ok=True)
    tools = {"tools": ["Read", "Write", "Bash", "WebFetch"], "allow": ASKED, "cwd": str(cwd), "root": str(run.dir), "usd": 1.0, "log_chars": 200, "max_files": 50, "max_bytes": 1_000_000}

    def mock():
        (cwd / "build.py").write_text("print('built')\n")
        llm.LAST_META["tool_calls"] = [{"n": 1, "name": "Write", "input": {"file_path": "build.py"}, "ok": True}]
        llm.LAST_META.update(report)
        return json.dumps({"say": "built"})
    return run.call("identity", '{"say": str}', "build it", mock, tools=tools)


def stored_row(run):
    return json.loads((Path(run.dir) / "calls.jsonl").read_text().splitlines()[-1])["tools"]


def test_the_row_names_what_the_connector_started_the_program_with_not_what_j2_asked(j2, make_run):
    run = make_run()
    run.post("user", "go")
    one_tools_call(run, {"allowed": GRANTED, "offered": ["Read", "Write"], "sandboxed": False})
    for row in (run.call_log[-1]["tools"], stored_row(run)):
        assert row["allowed"] == GRANTED and row["allowed"] != ASKED
        assert row["offered"] == ["Read", "Write"] and row["sandboxed"] is False


def test_a_sandboxed_call_is_told_apart_from_an_unsandboxed_one_with_the_same_rules(j2, make_run):
    run = make_run()
    run.post("user", "go")
    one_tools_call(run, {"allowed": ASKED, "offered": ["Read", "Bash"], "sandboxed": True})
    fenced = stored_row(run)
    one_tools_call(run, {"allowed": ASKED, "offered": ["Read", "Bash"], "sandboxed": False})
    unfenced = stored_row(run)
    assert fenced["allowed"] == unfenced["allowed"] and (fenced["sandboxed"], unfenced["sandboxed"]) == (True, False)


def test_when_the_connector_reported_nothing_the_row_makes_no_claim(j2, make_run):
    """Not J2's own request: that is what was asked for, and nobody says it was granted."""
    run = make_run()
    run.post("user", "go")
    one_tools_call(run, {})
    for row in (run.call_log[-1]["tools"], stored_row(run)):
        assert row["allowed"] is None and row["offered"] is None and row["sandboxed"] is None
