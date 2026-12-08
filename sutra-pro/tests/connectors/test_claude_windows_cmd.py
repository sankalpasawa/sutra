"""D585: Windows runs npm's `claude.cmd` through cmd.exe, which takes about 8,191 characters for the WHOLE command line.

A system prompt between roughly 8,000 and 20,000 characters used to go on the line (`--system-prompt <text>`, J2's threshold is 20,000) and Windows refused it
("The command line is too long."): the app showed "stopped unexpectedly". On Windows every system prompt now goes in the private file (`--system-prompt-file`),
whatever its length; macOS and Linux are pinned byte for byte. When Windows still refuses a line, the owner reads a plain sentence (`CommandTooLongError`).

These are pure tests: the platform switch `oslayer.IS_WINDOWS` is patched, and the child is either never started or a one-line Python that ends at once, so they run on
every system. No model is called.
"""
from __future__ import annotations

import json
import logging
import subprocess
import sys
from dataclasses import replace
from pathlib import Path

import pytest

from sutra_app import oslayer
from sutra_app.connectors import process as process_module
from sutra_app.connectors.base import Hooks, TurnPlan
from sutra_app.connectors.claude import SYSTEM_FILE_THRESHOLD, WINDOWS_INLINE_SYSTEM_MAX, ClaudeConnector, ClaudeParser
from sutra_app.connectors.errors import CliMissingError, CommandTooLongError, CrashedError, FlagUnsupportedError, ProtocolError, ProviderError
from sutra_app.connectors.models import ConnectorConfig, RouteContext
from sutra_app.connectors.process import Command, ExitInfo, ProcessRunner, remove_path

EXE = "C:\\Users\\someone\\AppData\\Roaming\\npm\\claude.cmd"      # where npm puts the launcher: about fifty characters of the line
CMD_EXE_SAYS = "The command line is too long.\r\n"                  # cmd.exe's own words, as the colleague's report quotes them
PLAIN = ("Windows refused to start Claude: the command line is too long. There is nothing to change on your side: please report it. "
         "The log says how long each part of the command was, never what it said.")
HEAD = [EXE, "-p", "--output-format", "stream-json", "--verbose", "--model", "sonnet", "--effort", "high"]
TAIL = ["--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence"]
CMD_EXE_LIMIT = 8191                                                 # the whole line, cmd.exe
ROOM_CEILING = 7500                                                  # the lead's line: a legitimate call past it is a follow-up decision (brief W5-WINCMD)


def text_of(n: int) -> str:
    """n characters that are not one repeated letter, so a file that holds the text holds exactly this."""
    return "".join(chr(97 + i % 26) for i in range(n))


@pytest.fixture
def conn(tmp_path):
    return ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", claude_exe=EXE))


def plan_of(tmp_path, **kw) -> TurnPlan:
    base = dict(prompt="u", ctx=RouteContext(), model="sonnet", effort="high", workdir=str(tmp_path))
    base.update(kw)
    return TurnPlan(**base)


def build(conn, monkeypatch, windows, tmp_path, **kw) -> Command:
    """The real argv builder with the platform switch set for this one call (never left on: a real child must start normally)."""
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", windows)
        return conn.build_command(plan_of(tmp_path, **kw))


def value(argv, flag):
    return argv[argv.index(flag) + 1]


def gone_after_the_child_ends(cmd: Command) -> None:
    """Run a real one-line child with this command's cleanup list, as the app does for the CLI: whatever the build wrote must be removed when it ends."""
    info = ProcessRunner().run(replace(cmd, argv=(sys.executable, "-c", "pass")))
    assert info.ok
    assert all(not Path(path).exists() for path in cmd.cleanup)


# ---- Windows: every system prompt goes in the private file ---------------------------------------------------------------------

@pytest.mark.parametrize("n", [100, 9_000, 25_000])
def test_windows_passes_every_system_prompt_in_a_file(conn, monkeypatch, tmp_path, n):
    system = text_of(n)
    cmd = build(conn, monkeypatch, True, tmp_path, system=system)
    argv = list(cmd.argv)
    path = Path(value(argv, "--system-prompt-file"))
    assert argv == HEAD + ["--system-prompt-file", str(path)] + TAIL                    # the whole line: no text on it, nothing else changed
    assert "--system-prompt" not in argv and system not in argv
    assert path.read_text(encoding="utf-8") == system and path.name == "system.md"       # the file holds exactly the text
    assert cmd.cleanup == (str(path.parent),) and path.is_file()
    gone_after_the_child_ends(cmd)                                                     # the existing cleanup removes it


def test_windows_keeps_an_empty_system_prompt_as_it_was(conn, monkeypatch, tmp_path):
    cmd = build(conn, monkeypatch, True, tmp_path, system="")
    assert list(cmd.argv) == HEAD + ["--system-prompt", ""] + TAIL and cmd.cleanup == ()      # nothing to put in a file


def test_windows_file_and_other_files_share_one_folder_that_is_cleaned(conn, monkeypatch, tmp_path):
    cmd = build(conn, monkeypatch, True, tmp_path, system=text_of(9_000), tools=("sutra",))
    argv = list(cmd.argv)
    assert Path(value(argv, "--system-prompt-file")).parent == Path(value(argv, "--mcp-config")).parent
    assert cmd.cleanup == (str(Path(value(argv, "--mcp-config")).parent),)               # one folder, so one removal takes both
    gone_after_the_child_ends(cmd)


# ---- macOS and Linux: today's threshold, pinned -----------------------------------------------------------------------------------

@pytest.mark.parametrize("n", [0, 100, 9_000, SYSTEM_FILE_THRESHOLD])
def test_elsewhere_a_system_prompt_up_to_the_threshold_stays_on_the_line(conn, monkeypatch, tmp_path, n):
    system = text_of(n)
    cmd = build(conn, monkeypatch, False, tmp_path, system=system)
    assert list(cmd.argv) == HEAD + ["--system-prompt", system] + TAIL and cmd.cleanup == ()      # byte for byte what it was


@pytest.mark.parametrize("n", [SYSTEM_FILE_THRESHOLD + 1, 25_000])
def test_elsewhere_a_longer_system_prompt_goes_in_the_file(conn, monkeypatch, tmp_path, n):
    system = text_of(n)
    cmd = build(conn, monkeypatch, False, tmp_path, system=system)
    argv = list(cmd.argv)
    path = Path(value(argv, "--system-prompt-file"))
    assert argv == HEAD + ["--system-prompt-file", str(path)] + TAIL
    assert path.read_text(encoding="utf-8") == system and cmd.cleanup == (str(path.parent),)
    gone_after_the_child_ends(cmd)


# ---- the retry for a CLI that does not know the file flag --------------------------------------------------------------------------

def no_file_flag() -> FlagUnsupportedError:
    return FlagUnsupportedError("x", provider="claude", detail={"flag": "--system-prompt-file"})


@pytest.mark.parametrize("n", [100, WINDOWS_INLINE_SYSTEM_MAX])
def test_windows_retries_inline_a_prompt_that_fits_the_line(conn, monkeypatch, tmp_path, n):
    system = text_of(n)
    plan = plan_of(tmp_path, system=system)
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", True)
        retry = conn.recover(plan, no_file_flag())
        assert retry is not None and retry.inline_system is True
        argv = list(conn.build_command(retry).argv)
    assert argv == HEAD + ["--system-prompt", system] + TAIL                           # the second try has it on the line, and nothing else changed


@pytest.mark.parametrize("n", [WINDOWS_INLINE_SYSTEM_MAX + 1, 9_000, 25_000])
def test_windows_does_not_send_a_long_prompt_inline_it_ends_in_the_plain_error(conn, monkeypatch, tmp_path, n):
    plan = plan_of(tmp_path, system=text_of(n))
    first = no_file_flag()
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", True)
        with pytest.raises(CommandTooLongError) as caught:
            conn.recover(plan, first)
    error = caught.value
    assert error.__cause__ is first and error.code == "command_too_long"
    assert error.user_message() == PLAIN + " This Claude also does not accept the system prompt from a file, so update it."
    assert error.detail["system_chars"] == n and error.detail["inline_max"] == WINDOWS_INLINE_SYSTEM_MAX


@pytest.mark.parametrize("n,retried", [(100, False), (SYSTEM_FILE_THRESHOLD, False), (SYSTEM_FILE_THRESHOLD + 1, True), (25_000, True)])
def test_elsewhere_the_retry_is_as_it_was(conn, monkeypatch, tmp_path, n, retried):
    plan = plan_of(tmp_path, system=text_of(n))
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", False)
        retry = conn.recover(plan, no_file_flag())
    assert (retry is not None) is retried and (retry is None or retry.inline_system is True)


def test_no_other_error_is_recovered(conn, monkeypatch, tmp_path):
    other_flag = FlagUnsupportedError("x", provider="claude", detail={"flag": "--json-schema"})
    with monkeypatch.context() as patch:
        patch.setattr(oslayer, "IS_WINDOWS", True)
        assert conn.recover(plan_of(tmp_path, system=text_of(25_000)), other_flag) is None
        assert conn.recover(plan_of(tmp_path, system=text_of(25_000)), CrashedError("x", provider="claude")) is None
        assert conn.recover(plan_of(tmp_path, system=text_of(100), inline_system=True), no_file_flag()) is None      # already inline: once only


# ---- the whole call: what the spawns see (no process: a scripted runner) ------------------------------------------------------------

RESULT = json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": "ok", "session_id": "s1", "total_cost_usd": 0.0,
                     "usage": {"input_tokens": 1, "output_tokens": 1}})
UNKNOWN_FLAG = ([], "error: unknown option '--system-prompt-file'\n", 1)
ANSWER = ([RESULT], "", 0)
CMD_REFUSED = ([], CMD_EXE_SAYS, 1)


class Proc:
    """What `ProcessRunner.start` returns, for the parts `_spawn` uses. `wait` removes the command's cleanup list, as the real one does when the child is done."""

    pid = 1

    def __init__(self, cmd, lines, stderr, returncode):
        self.cmd, self._lines = cmd, lines
        self._info = ExitInfo(returncode=returncode, reason="exit", stderr_tail=stderr, seconds=0.0, pid=1)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None

    def lines(self):
        return iter(self._lines)

    def wait(self):
        for path in self.cmd.cleanup:
            remove_path(path)
        return self._info

    def cancel(self, *args):
        return False


class ScriptRunner:
    def __init__(self, *outcomes):
        self.outcomes, self.commands = list(outcomes), []

    def start(self, cmd, *, timeout_s=None, idle_timeout_s=None):
        self.commands.append(cmd)
        lines, stderr, returncode = self.outcomes.pop(0)
        return Proc(cmd, lines, stderr, returncode)


class Seen(Hooks):
    def __init__(self):
        self.records = []

    def after_call(self, record):
        self.records.append(record)


@pytest.fixture
def windows(monkeypatch):
    monkeypatch.setattr(oslayer, "IS_WINDOWS", True)


def scripted(tmp_path, *outcomes):
    runner = ScriptRunner(*outcomes)
    return ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", claude_exe=EXE), runner=runner), runner


def test_a_call_with_a_long_prompt_on_an_old_cli_never_sends_the_prompt_inline_on_windows(windows, tmp_path):
    conn, runner = scripted(tmp_path, UNKNOWN_FLAG)
    system, hooks = text_of(25_000), Seen()
    with pytest.raises(CommandTooLongError) as caught:
        conn.call_text("x", system=system, hooks=hooks)
    assert caught.value.user_message().startswith(PLAIN)
    assert len(runner.commands) == 1 and "--system-prompt-file" in runner.commands[0].argv      # one spawn, with the file: no second one with the text on the line
    assert all(system not in argv_word for cmd in runner.commands for argv_word in cmd.argv)
    assert [r.code for r in hooks.records] == ["cli_flag_unsupported"]


def test_a_call_with_a_short_prompt_on_an_old_cli_goes_on_inline_on_windows(windows, tmp_path):
    conn, runner = scripted(tmp_path, UNKNOWN_FLAG, ANSWER)
    system = text_of(5_000)
    assert conn.call_text("x", system=system).text == "ok"
    first, second = (list(cmd.argv) for cmd in runner.commands)
    assert "--system-prompt-file" in first and "--system-prompt" not in first
    assert value(second, "--system-prompt") == system and "--system-prompt-file" not in second


# ---- cmd.exe's own refusal ------------------------------------------------------------------------------------------------------------

def test_cmd_exes_message_is_the_plain_sentence_and_not_a_crash(windows, tmp_path, caplog):
    conn, runner = scripted(tmp_path, CMD_REFUSED)
    system, hooks = text_of(9_000), Seen()
    with caplog.at_level(logging.WARNING, logger="sutra_app.connectors.claude"), pytest.raises(CommandTooLongError) as caught:
        conn.call_text("x", system=system, hooks=hooks)
    error = caught.value
    assert error.user_message() == PLAIN and str(error) == PLAIN and error.provider == "claude" and error.code == "command_too_long"
    assert (error.retryable, error.fallback_ok, error.kind) == (False, True, "unavailable")      # the same line fails the same way; the other provider may answer
    assert error.detail["system_chars"] == 9_000 and error.detail["system_in_file"] is True and error.detail["exit"] == 1
    assert system[:60] not in json.dumps(error.as_dict())                                  # what leaves the process holds sizes, never the prompt
    assert len(runner.commands) == 1
    record, = hooks.records
    assert (record.code, record.ran) == ("command_too_long", False)                        # claude never started: the run's dollar budget counts no cost for it
    said = " ".join(r.getMessage() for r in caplog.records)
    assert "system prompt is 9000 characters" in said and "in a file" in said and system[:60] not in said      # the log holds sizes, never text (not even the start of it)


def test_the_log_says_the_schema_size_too_and_never_the_schema(windows, tmp_path, caplog):
    conn, _ = scripted(tmp_path, CMD_REFUSED)
    schema = {"type": "object", "properties": {"secret_field_name": {"type": "string", "description": "d" * 3000}}}
    with caplog.at_level(logging.WARNING, logger="sutra_app.connectors.claude"), pytest.raises(CommandTooLongError) as caught:
        conn.call_json("x", schema=schema, system="s")
    from sutra_app.connectors.schema import to_json_schema
    size = len(json.dumps(to_json_schema(schema), ensure_ascii=False, separators=(",", ":")))       # what the CLI is given after `--json-schema`
    assert caught.value.detail["schema_chars"] == size > 3_000
    said = " ".join(r.getMessage() for r in caplog.records)
    assert f"the --json-schema is {size} characters" in said and "secret_field_name" not in said


@pytest.mark.parametrize("stderr", ["The command line is too long.\r\n", "THE COMMAND LINE IS TOO LONG.", "'claude' failed:\nThe command line is too long.\nPress any key"])
def test_the_parser_reads_cmd_exes_words_on_any_line_in_any_case(stderr):
    parser = ClaudeParser(TurnPlan(prompt="u", ctx=RouteContext(), system="s"))
    with pytest.raises(CommandTooLongError) as caught:
        parser.finish(ExitInfo(returncode=1, reason="exit", stderr_tail=stderr, seconds=0.0, pid=1))
    assert caught.value.user_message() == PLAIN


def test_an_unrelated_crash_still_says_stopped_unexpectedly():
    parser = ClaudeParser(TurnPlan(prompt="u", ctx=RouteContext(), system="s"))
    with pytest.raises(CrashedError) as caught:
        parser.finish(ExitInfo(returncode=1, reason="exit", stderr_tail="Segmentation fault\n", seconds=0.0, pid=1))
    assert caught.value.user_message() == "claude stopped unexpectedly (exit 1)" and caught.value.code == "crashed"


def test_the_words_alone_are_not_enough_the_exit_must_fail_and_no_stream_may_have_started():
    stderr = CMD_EXE_SAYS
    plan = TurnPlan(prompt="u", ctx=RouteContext(), system="s")
    with pytest.raises(ProtocolError):                                                  # exit 0 and no result: not this refusal
        ClaudeParser(plan).finish(ExitInfo(returncode=0, reason="exit", stderr_tail=stderr, seconds=0.0, pid=1))
    started = ClaudeParser(plan)
    started.feed(json.dumps({"type": "system", "subtype": "init", "session_id": "s", "model": "m", "tools": [], "mcp_servers": []}))
    with pytest.raises(CrashedError):                                                   # claude ran and printed: whatever cmd.exe said is not why it ended
        started.finish(ExitInfo(returncode=1, reason="exit", stderr_tail=stderr, seconds=0.0, pid=1))


# ---- Windows could not even create the process ------------------------------------------------------------------------------------------

def os_error(kind, code, text="The filename or extension is too long"):
    """What Python raises on Windows: ERROR_FILENAME_EXCED_RANGE (206) arrives as a FileNotFoundError (the errno table maps it to ENOENT); 87 is a plain OSError."""
    error = kind(2 if kind is FileNotFoundError else 22, text)
    error.winerror = code
    return error


def refusing(monkeypatch, error):
    def popen(*args, **kwargs):
        raise error
    monkeypatch.setattr(subprocess, "Popen", popen)


@pytest.mark.parametrize("kind,code", [(FileNotFoundError, 206), (OSError, 206), (OSError, 87)])
def test_windows_not_creating_the_process_is_the_plain_sentence(monkeypatch, tmp_path, caplog, kind, code):
    refusing(monkeypatch, os_error(kind, code))
    leftover = tmp_path / "leftover"
    leftover.mkdir()
    cmd = Command(argv=("claude.cmd", "-p", "--json-schema", "x" * 9_000), cwd=str(tmp_path), cleanup=(str(leftover),), provider="claude")
    with caplog.at_level(logging.WARNING, logger="sutra_app.connectors.process"), pytest.raises(CommandTooLongError) as caught:
        ProcessRunner().start(cmd)
    error = caught.value
    assert error.user_message() == PLAIN and error.provider == "claude" and not isinstance(error, (CliMissingError, ProviderError))
    assert error.detail["winerror"] == code and error.detail["long_parts"] == {"--json-schema": 9_000} and isinstance(error.__cause__, OSError)
    assert not leftover.exists()                                                       # the command's files are removed as for any failed start
    said = " ".join(r.getMessage() for r in caplog.records)
    assert f"WinError {code}" in said and "--json-schema': 9000" in said and "x" * 100 not in said


def test_other_failures_to_start_keep_their_words(monkeypatch, tmp_path):
    cmd = Command(argv=("claude.cmd", "-p"), cwd=str(tmp_path), provider="claude")
    refusing(monkeypatch, FileNotFoundError(2, "No such file or directory"))
    with pytest.raises(CliMissingError):                                               # a 206 is a FileNotFoundError too, but only a 206 is the line
        ProcessRunner().start(cmd)
    refusing(monkeypatch, os_error(OSError, 5, "Access is denied"))
    with pytest.raises(ProviderError) as caught:
        ProcessRunner().start(cmd)
    assert not isinstance(caught.value, CommandTooLongError) and "could not be started: Access is denied" in str(caught.value)
    refusing(monkeypatch, PermissionError(13, "Permission denied"))
    with pytest.raises(ProviderError):
        ProcessRunner().start(cmd)


def test_the_connector_reports_a_line_windows_cannot_create_in_plain_words(monkeypatch, tmp_path):
    refusing(monkeypatch, os_error(FileNotFoundError, 206))
    hooks = Seen()
    conn = ClaudeConnector(ConnectorConfig(data_dir=tmp_path / "data", work_root=tmp_path / "work", claude_exe=EXE))
    with pytest.raises(CommandTooLongError) as caught:
        conn.call_text("x", system="s", hooks=hooks)
    assert caught.value.user_message() == PLAIN
    record, = hooks.records
    assert (record.code, record.ran) == ("command_too_long", False)


# ---- the residual risk: what else is on the line ----------------------------------------------------------------------------------------

def realistic_schemas() -> dict[str, dict]:
    """Every JSON schema the app sends natively with the CLI's `--json-schema`: the chat agent's stages, each built-in artifact reply (with the first builder's design and the status
    list), and the reviewer's verdict. A specialised template created at run time is not in the code, so it is not here."""
    import sutra_app.orchestrator.agent.agent  # noqa: F401  (registers the families the chat agent asks for)
    from sutra_app.engine import j2, j2_artifact_models as models
    from sutra_app.library.registry import REGISTRY
    from sutra_app.nodes import reviewer

    found: dict[str, dict] = {}
    for family, kw in (("chat_turn", {"kind": "decide"}), ("chat_turn", {"kind": "assignments"}), ("chart_change_request", {}), ("node_plan", {})):
        found[f"chat agent {family} {kw.get('kind', '')}".strip()] = REGISTRY.transport_schema(family, **kw)
    design = {k: v for k, v in models.transport_schema(j2.style_model()).items() if k != "$schema"}
    for kind in models.kinds():
        for section, model in models.section_models(kind).items():
            found[f"artifact {kind} / {section}"] = models.reply_schema(model, {"item_status": j2.ITEM_STATUS_SCHEMA})
            if kind == "website":                                                      # only the first PAGE builder also writes the style guide (J2 `first`: no document does)
                found[f"artifact {kind} / {section} (first builder)"] = models.reply_schema(model, {"design": design, "item_status": j2.ITEM_STATUS_SCHEMA})
    found["reviewer verdict"] = reviewer.VERDICT_SCHEMA
    return found


def line_length(cmd: Command) -> int:
    """What Windows is given for this command: the arguments quoted as CreateProcess wants them (`subprocess.list2cmdline`, which Python uses there; every quote of a JSON schema costs a backslash)."""
    return len(subprocess.list2cmdline(list(cmd.argv)))


def test_the_longest_realistic_line_on_windows_leaves_room(conn, monkeypatch, tmp_path):
    from sutra_app.connectors.schema import to_json_schema
    from sutra_app.connectors.workdir import Folder
    from sutra_app.engine.port import ToolGrant

    grant = ToolGrant(tools=("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch"),
                      allow=("Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "WebFetch(domain:*)"),
                      cwd=str(tmp_path), root=str(tmp_path), usd=0.5, log_chars=300)
    session = "11111111-1111-4111-8111-111111111111"
    scope = tuple(f"src/module{i}/feature" for i in range(10))
    lines: dict[str, int] = {}

    def measure(name, **kw):
        cmd = build(conn, monkeypatch, True, tmp_path, model="claude-sonnet-4-5-20250929", **kw)
        lines[name] = line_length(cmd)
        for path in cmd.cleanup:
            remove_path(path)

    for size in (100, 9_000, 25_000):                                                  # the judge's and the planner's calls: a system prompt and no schema
        measure(f"one-shot, system prompt of {size} characters", system=text_of(size))
    for name, schema in realistic_schemas().items():
        measure(f"one-shot with {name} schema", system=text_of(25_000), schema=to_json_schema(schema))
    measure("builder tools grant", system=text_of(25_000), run_tools=grant, persist=True, provider_session_id=session)
    measure("chat in the owner's folder (edit, 10 write scopes) with tools", system=text_of(25_000), folder=Folder(str(tmp_path), edit=True, scope=scope),
            tools=("sutra", "github"), oneshot=False, partials=True, provider_session_id=session)

    prompt_only = [lines[f"one-shot, system prompt of {size} characters"] for size in (100, 9_000, 25_000)]
    assert len(set(prompt_only)) == 1 and prompt_only[0] < 1_000, prompt_only            # the prompt never reaches the line: its length does not change it
    longest = max(lines, key=lines.get)
    assert lines[longest] < ROOM_CEILING, f"{longest}: {lines[longest]} characters of cmd.exe's {CMD_EXE_LIMIT}; {len(lines)} call shapes measured: {sorted(lines.values())[-3:]}"
    assert len(lines) > 10                                                             # the schemas were really enumerated, not an empty loop (D591: 13 call shapes; the seven document types had made it more than 60)
