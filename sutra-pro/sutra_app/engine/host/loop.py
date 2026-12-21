"""The engine process: `main()` (engine design 4.7, flows F1, F5, F7).

    python -m sutra_app.engine --run-dir <data>/departments/<dept>/runs/<run id> [--mock]

One run is one process. The orchestrator makes the run folder, writes `task.json` and the empty `inbox.jsonl` and
`events.jsonl`, and spawns this; the host

 1. checks the folder and reads `task.json` (a bad folder or task: `run.ended{crashed, start_failed}` and exit 2);
 2. resolves the settings, writes `settings.json`, exports the J2 environment BEFORE `engine.j2` is imported (J2 reads it at
    import), seeds the global template library once;
 3. builds the model port (`ScriptedPort` in mock mode, else the connector layer's `make_port` + `preflight`; a failure is
    `run.ended{crashed, start_failed}` and exit 3), binds the call tag and the run overhead atom key (`llm`);
 4. picks the hooks (`SUTRA_HOOKS`, default the function-node layer, falling back to `EventHooks`), imports J2 and makes the
    `J2Run`; decides the seed (`rehydrate`, else fresh with the old files as `upstream`), emits `run.started`, posts the host's
    own `system` lines, starts the publisher, the heartbeat and the inbox, and hands `user_text` to `run.user_says`;
 5. ticks every 150 ms: inbox lines in, publisher notes, thread watch; the run ends when it is `waiting` and not paused:
    final publish, `run.ended`, exit 0.

Exit codes: 0 normal (also a stop line), 2 bad run folder or task, 3 could not start, 70 internal error, 143 SIGTERM.
`main()` returns the code; `python -m sutra_app.engine` passes it to `sys.exit`. `make_port` is the one test seam:
`make_port(sink=..., mock=..., task=..., paths=...)` replaces the default port.
"""
import argparse
import importlib
import json
import os
from sutra_app import oslayer
import re
import shutil
import signal
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from typing import Any, Optional

from pydantic import ValidationError

from sutra_app.library.types import clip, overhead_atom_id

from .. import llm
from ..events import EventError, EventUsageSink, EventWriter, run_ended_event, run_started_event
from ..hooks import EventHooks, load_validator
from ..paths import DataPaths, RunDirError, load_env_file
from ..port import CallTag, ModelError, PortSpec
from ..rehydrate import HOST_FILES
from ..spec import (
    EngineSettings, is_output_name, is_run_template_id, run_template_keys, SettingsError, TaskSpec, read_settings_file,
)
from ..winsandbox import SANDBOX_ENV, UNFENCED_ENV, UNFENCED_LINE
from .export import deliverable_files
from .heartbeat import Heartbeat, heartbeat_interval
from .inbox import Inbox
from .toollog import ToolLog, log_path
from .toolscrub import blank_tool_inputs
from .handoff import CHANGES_FILE

__all__ = ["main", "Host", "StartFailed", "TICK_S", "STOP_WAIT_S", "DEAD_THREAD_GRACE_S", "REVIEWER_SETTLE_S", "DEFAULT_HOOKS", "outcome_status",
           "EXIT_OK", "EXIT_BAD_TASK", "EXIT_START_FAILED", "EXIT_INTERNAL", "EXIT_TERM"]

EXIT_OK, EXIT_BAD_TASK, EXIT_START_FAILED, EXIT_INTERNAL, EXIT_TERM = 0, 2, 3, 70, 143
TICK_S = 0.15                      # the inbox is polled every 150 ms
STOP_WAIT_S = 4.0                  # how long a stop waits for the run thread (the whole stop finishes inside 6 s)
DEAD_THREAD_GRACE_S = 1.0          # status "running" with nobody holding the run lock for this long: the run thread died
REVIEWER_SETTLE_S = 0.25           # after a late reviewer was discarded: how long its thread may take to leave a write it had already begun (D179)
DEFAULT_HOOKS = "sutra_app.engine.fnodes.layer:factory"
STOP_OUTCOME = "Stopped: stopped on request"
TERM_OUTCOME = "Stopped: the process was asked to stop (SIGTERM)"
UPSTREAM_MAX_BYTES = 20_000_000
SEED_FILES = ("goal.json", "summary.json", "workflows.json", "documents.json", "workflow_artifacts.jsonl")      # P56 (D472); documents.json: an old chain's record, read as upstream (D591)
SEED_TREES = ("site", "artifacts")
SEED_SUFFIXES = (".md", ".docx")
_HOOK_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_.]*:[A-Za-z_][A-Za-z0-9_]*")


class StartFailed(Exception):
    """The run cannot start. `reason` is plain words for 'could not start: <reason>'; `exit_code` is 2 or 3."""

    def __init__(self, reason: str, exit_code: int = EXIT_START_FAILED, chat: bool = False):
        super().__init__(reason)
        self.reason, self.exit_code, self.chat = reason, exit_code, chat


NEEDS_PERMISSION = "Your computer did not allow it"          # the outcome prefix (plain words: the owner reads it) of a run the computer refused a file to (MAN-15): written by the host, read by the orchestrator, nothing a node writes
_OS_REFUSAL = re.compile(r"^(?:Crashed: )?(?:\[(?:Errno (?:1|13)|WinError 5)\]|(?:PermissionError)\b)")      # the start of the text of a Python OSError that the system refused


def permission_outcome(exc_or_text: Any) -> Optional[str]:
    """`Your computer did not allow it: ...` when `exc_or_text` is a refusal of the computer: a PermissionError (or an OSError with EPERM, EACCES, WinError 5), or the text a Python OSError of that kind makes
    (J2 keeps only the text of the error that crashed a run). None otherwise. Only this prefix is read as a permission need: the words of a node are never matched (m5)."""
    import errno
    if isinstance(exc_or_text, PermissionError) or (isinstance(exc_or_text, OSError) and (exc_or_text.errno in (errno.EPERM, errno.EACCES) or getattr(exc_or_text, "winerror", None) == 5)):
        return f"{NEEDS_PERMISSION}: {type(exc_or_text).__name__}"
    if isinstance(exc_or_text, str) and _OS_REFUSAL.match(exc_or_text.strip()):
        return f"{NEEDS_PERMISSION}: {clip(exc_or_text.strip(), 300)}"
    return None


def outcome_status(outcome: Optional[str]) -> str:
    """The `run.ended` status of a run that is over, by the rule of J2's `_write_summary`."""
    text = outcome or ""
    for prefix, status in (("Done with open items", "done_with_open_items"), ("Done", "done"), ("Crashed", "crashed")):
        if text.startswith(prefix):
            return status
    return "stopped"


def extra_env(node, work: Optional[str]) -> dict:
    """What the host adds to J2's environment (None: unset). J2_STEP_USD (D489, amends D424): a project step's dollars (D381), which P51's gate
    checks before every call (P70) while its credits stay its slice (D320). J2_WORK_FOLDER (D487): the team's working folder, which a real run may
    use without the brief naming it (P68)."""
    usd = getattr(getattr(node, "caps", None), "usd", None)
    return {"J2_STEP_USD": repr(float(usd)) if usd is not None else None, "J2_WORK_FOLDER": work or None}


def _parse(argv) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="python -m sutra_app.engine", description="Run one department task (one process).")
    parser.add_argument("--run-dir", required=True, help="<data>/departments/<dept>/runs/<run id>, made by the orchestrator")
    parser.add_argument("--mock", action="store_true", help="scripted replies instead of a model (J2's mock mode)")
    return parser.parse_args(argv)


def shared_key_files(run) -> list[str]:
    """D639: the key files the run's real runs use (`secret_files`, each one named in the brief and checked by the engine's _register)."""
    return sorted({path for w in getattr(run, "workflows", None) or [] for path in ((w.get("real_run") or {}).get("secret_files") or {}).values()})


def file_secrets(paths) -> list[str]:
    from sutra_app.connectors.egress import file_secrets as read      # lazily, as the port is: the engine starts without the connector layer
    return read(paths)


def main(argv=None, *, make_port: Optional[Callable[..., Any]] = None) -> int:
    args = _parse(argv)
    return Host(args, make_port).execute()


def _atomic_write(path: Path, text: str) -> None:
    tmp = oslayer.temp_path(path)      # oslayer.temp_target maps it back to `path`
    fd = os.open(tmp, os.O_WRONLY | oslayer.O_BINARY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    oslayer.replace(tmp, path)


def _stderr(text: str) -> None:
    print(text, file=sys.stderr, flush=True)


class Host:
    """The state of one engine process. `execute()` runs it and returns the exit code."""

    def __init__(self, args, make_port: Optional[Callable[..., Any]] = None):
        self.args = args
        self.make_port = make_port
        self.paths: Optional[DataPaths] = None
        self.writer: Optional[EventWriter] = None
        self.task: Optional[TaskSpec] = None
        self.settings: Optional[EngineSettings] = None
        self.mock = False
        self.port = None
        self.meter = None                    # the node meter (MAN-9), made when the port is
        self.sink: Optional[EventUsageSink] = None
        self.hooks = None
        self.publisher = None
        self.heartbeat: Optional[Heartbeat] = None
        self.inbox: Optional[Inbox] = None
        self.run = None
        self.selection = None                       # the output the engine chose for the brief (capabilities.Selection)
        self.dropped_pin = None                     # a pinned type this version does not have, dropped at the start (_check_output_known); said once in the run's chat
        self.has_folder = False
        self.folder_watch = None                    # the baseline of the owner's folder for an output that leaves a deliverable (folder_watch.FolderWatch)
        self._deliverable_written = False
        self.context = None                         # the capabilities' view of the run (EngineContext), made with the run
        self.stopping = threading.Event()          # set before the port is closed (a stop line or SIGTERM)
        self._terminate = threading.Event()
        self._ended = False
        self._thread_exc: Optional[BaseException] = None
        self._reviewer_late = False                 # the reviewer outlived `reviewer_wait` and was discarded (D179)
        self._dead_since: Optional[float] = None
        self._saved_hook = None
        self._saved_sigterm = None
        self._function_nodes_off: Optional[str] = None     # why the function-node layer could not be built, else None
        self.unfenced = False                       # the owner's switch "run without the sandbox" is in force for this run (D574): the launcher said so and the settings agree

    # ---- the whole process --------------------------------------------------------------------------------------------
    def execute(self) -> int:
        try:
            try:
                self._prepare()
            except StartFailed as failure:
                return self._start_failed(failure)
            except Exception as exc:  # noqa: BLE001
                return self._internal(exc)
            try:
                return self._serve()
            except Exception as exc:  # noqa: BLE001
                return self._internal(exc)
        finally:
            self._cleanup()

    def trace(self, type: str, data: Optional[dict] = None) -> None:
        if self.writer is not None and not self.writer.closed:
            try:
                self.writer.trace(type, data)
            except (EventError, OSError):
                pass

    # ---- failing before the run exists ----------------------------------------------------------------------------------
    def _start_failed(self, failure: StartFailed) -> int:
        outcome = clip(f"could not start: {failure.reason}", 2000)
        _stderr(outcome)
        if failure.chat and self.paths is not None:
            self._chat_system_line(failure.reason)
        self._emit_ended("crashed", outcome, "start_failed")
        return failure.exit_code

    def _internal(self, exc: BaseException) -> int:
        import traceback
        _stderr("engine host: internal error\n" + "".join(traceback.format_exception(exc)))
        if self.run is not None:
            self.stopping.set()
        said = self._permission_said(exc)
        if said:
            self._emit_ended("crashed", clip(f"{said}. ", 100) + clip(f"Crashed: {type(exc).__name__}: {exc}", 1900), "internal")
        else:
            self._emit_ended("crashed", clip(f"Crashed: {type(exc).__name__}: {exc}", 2000), "internal")           # exactly what an ordinary run always wrote (G24)
        return EXIT_INTERNAL

    def _blank_tool_inputs(self) -> None:
        """For a run that is a node of a project only: the inputs of the tool calls in `calls.jsonl` and `snapshot.json` are emptied (names and results stay). Never fails the end of a run."""
        if getattr(getattr(self, "task", None), "node", None) is None or self.paths is None:
            return
        try:
            failed: list[str] = []
            blank_tool_inputs(self.paths.run_dir, failed)
            if failed:                                                            # the inputs stay in that file: the trace says so, the run still ends (N-12)
                self.trace("publish.error", {"where": "tool inputs", "error": clip("could not empty the tool inputs of " + ", ".join(failed), 300)})
        except Exception as exc:  # noqa: BLE001
            self.trace("publish.error", {"where": "tool inputs", "error": clip(f"{type(exc).__name__}: {exc}", 300)})

    def _permission_said(self, what: Any) -> Optional[str]:
        """The "Your computer did not allow it" prefix, only for a run that is a node of a project (G24, D340 b): an ordinary run's crash text is what it always was, byte for byte."""
        return permission_outcome(what) if getattr(getattr(self, "task", None), "node", None) is not None else None

    def _emit_ended(self, status: str, outcome: str, code: Optional[str]) -> None:
        """`run.ended`, once, the last line. Best effort: a closed or missing writer is only a stderr line."""
        if self._ended:
            return
        self._ended = True
        if self.writer is None:
            return
        self._write_deliverable()                   # before the last line: the server reads the file when it applies run.ended
        self._blank_tool_inputs()                   # a node's tool inputs are not kept in its record (R11, D344)
        try:
            self.writer.emit(run_ended_event(status=status, outcome=outcome, code=code))
        except (EventError, OSError) as exc:
            _stderr(f"engine host: run.ended not written: {exc}")

    def _chat_system_line(self, text: str) -> None:
        """A `system` line in `chat.jsonl` without a `J2Run` (the preflight failed before J2 was imported)."""
        path = self.paths.run_dir / "chat.jsonl"
        lines = []
        if not path.exists():
            chosen = self.settings.output if self.settings and self.settings.output != "auto" else None       # no type chosen yet (D165)
            lines.append({"meta": True, "run": self.paths.run_id[3:], "output": chosen,
                          "j2_fixes": int(self.settings.fixes) if self.settings else 0, "force_audit_fail": None,
                          "force_question": None, "test_lessons": None,
                          "realization": int(self.settings.realization) if self.settings else 1, "provider": None,
                          "model": None, "mock": False})
        lines.append({"id": 1, "t": time.strftime("%H:%M:%S"), "who": "system", "text": f"Could not start: {text}", "step": 0})
        try:
            with open(path, "a", encoding="utf-8") as f:
                f.writelines(json.dumps(line, ensure_ascii=False) + "\n" for line in lines)
        except OSError as exc:
            _stderr(f"engine host: chat.jsonl not written: {exc}")

    # ---- steps 1 to 6: before the run exists --------------------------------------------------------------------------
    def _prepare(self) -> None:
        self._locate()
        self._read_task()
        self._settings_and_env()
        self._make_port()
        self._make_run()

    def _locate(self) -> None:
        run_dir = Path(os.path.abspath(self.args.run_dir))
        try:
            self.paths = DataPaths.from_run_dir(run_dir)
        except (RunDirError, ValueError) as exc:
            if (run_dir / EventWriter.EVENTS_NAME).is_file():       # the folder is foreign but the orchestrator's file is there
                try:
                    self.writer = EventWriter(run_dir)
                except OSError:
                    pass
            raise StartFailed(str(exc), EXIT_BAD_TASK) from None
        try:
            self.writer = EventWriter(self.paths.run_dir)
        except OSError as exc:
            raise StartFailed(f"events.jsonl cannot be opened: {exc}", EXIT_BAD_TASK) from None

    def _read_task(self) -> None:
        try:
            text = self.paths.task_json.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            raise StartFailed(f"task.json cannot be read: {exc}", EXIT_BAD_TASK) from None
        try:
            task = TaskSpec.model_validate_json(text)
        except ValidationError as exc:
            why = "; ".join(f"{'.'.join(map(str, e['loc'])) or 'task'}: {e['msg']}" for e in exc.errors(include_url=False))
            raise StartFailed(f"task.json is invalid: {clip(why, 300)}", EXIT_BAD_TASK) from None
        if task.run_id != self.paths.run_id:
            raise StartFailed(f"task.json is for run {task.run_id}, not for the folder {self.paths.run_id}", EXIT_BAD_TASK)
        if task.dept_id != self.paths.dept_id:
            raise StartFailed(f"task.json is for department {task.dept_id}, not for the folder's {self.paths.dept_id}", EXIT_BAD_TASK)
        self.task = task
        if task.dropped_settings:
            self.trace("task.settings_dropped", {"keys": list(task.dropped_settings)})

    def _settings_and_env(self) -> None:
        paths, task = self.paths, self.task
        load_env_file()
        refused = [name for name in task.settings if name == SANDBOX_ENV]      # D574: the sandbox is the owner's switch, never a task's, whatever a task.json holds
        if refused:
            self.trace("task.settings_refused", {"keys": refused})
        try:
            self.settings = EngineSettings.layered(os.environ, read_settings_file(paths.engine_json),
                                                   read_settings_file(paths.dept_engine_json), {k: v for k, v in task.settings.items() if k not in refused})
        except SettingsError as exc:
            raise StartFailed(f"settings: {exc}") from None
        self.mock = bool(self.args.mock or llm.env_mock() or task.connector == "stub")
        said = os.environ.pop(UNFENCED_ENV, None) == "1"      # the launcher's word, taken out of the environment for good (a child program never sees it)
        self.unfenced = said and self.settings.sandbox is False and not self.mock      # in force for THIS run only when the settings really say the sandbox is off
        self._choose_output()
        try:
            _atomic_write(paths.settings_json, json.dumps(self.settings.model_dump(), indent=2) + "\n")
        except OSError as exc:
            raise StartFailed(f"settings.json cannot be written: {exc}") from None
        os.environ.update(self.settings.to_env())
        if task.node is not None:
            os.environ.pop("J2_USD_BUDGET", None)      # D424: a project's step is held by the project's dollars (D381, D418) and its slice (D320), not by P26
        for name, value in extra_env(task.node, self._work_folder()).items():
            if value:
                os.environ[name] = value
            else:
                os.environ.pop(name, None)
        if self.settings.output == "auto":
            os.environ.pop("J2_OUTPUT", None)          # no type chosen: J2 leaves it to its planner (D165)
        os.environ.update(paths.j2_env())
        if self.mock:
            os.environ["STUDIO_MOCK"] = "1"
        try:
            self._seed_library()
        except OSError as exc:
            raise StartFailed(f"the template library cannot be set up: {exc}") from None

    # ---- the output: `auto` is decided here, once, before J2 is imported (D129) ------------------------------------------------
    def _has_folder(self) -> bool:
        """True when the team (else the app) has a working folder that is still usable (the same store the router reads per call)."""
        return self._work_folder() is not None

    def _work_folder(self) -> Optional[str]:
        """The team's (else the app's) working folder that is still usable, as a path; None when there is none (D487)."""
        try:
            from sutra_app.connectors.workdir import WorkFolder      # read only: nothing is created in the data folder (the work root is not asked)
            grant = WorkFolder(self.paths.data_dir).team_grant(self.task.dept_id)
        except Exception:  # noqa: BLE001 - no connector layer or an unreadable file is "no folder", never a failed start
            return None
        return str(grant) if grant is not None else None

    def _seed_output(self) -> Optional[str]:
        """The output of the finished run this task continues (`seed_from`), or None: not a follow-up, or its run cannot be read.
        The same checks as `_seed`: a run of this department, not a link, not this very run."""
        seed = self.task.seed_from
        if not seed:
            return None
        source = self.paths.runs_dir / seed
        if source.is_symlink() or not source.is_dir() or source == self.paths.run_dir:
            return None
        found = None
        for name, pick in (("chat.jsonl", lambda row: row.get("output")), ("summary.json", lambda row: row.get("output_type"))):
            try:
                text = (source / name).read_text(encoding="utf-8")
                row = json.loads(text.splitlines()[0]) if name == "chat.jsonl" else json.loads(text)
                found = pick(row) if isinstance(row, dict) else None
            except (OSError, ValueError, IndexError):
                continue
            if is_output_name(found):          # the shape only: whether the type still exists is checked where J2 is loaded (D166)
                return found
        return None

    def _choose_output(self) -> None:
        """Replace `auto` by the concrete output (`capabilities.select_output`, a pure rule table: no model call), fix the settings that output
        needs (`capabilities.forced_settings`), and keep the decision: `self.selection` for the run's chat, `<run>/output.json` and one trace
        line."""
        from .. import capabilities
        task, settings = self.task, self.settings
        has_folder = self._has_folder()
        context = capabilities.EngineContext(task=task, settings=settings, paths=self.paths, data_dir=self.paths.data_dir,
                                             has_folder=has_folder, seed_output=self._seed_output())
        selection = capabilities.select_output(task.user_text, context)
        forced = {name: value for name, value in capabilities.forced_settings(selection.output).items()
                  if getattr(settings, name, value) != value}
        self.settings = settings.model_copy(update={"output": selection.output or "auto", **forced})      # no type: J2's planner chooses (D165)
        self.selection, self.has_folder = selection, has_folder
        record = {"choice": settings.output, "output": selection.output, "rule": selection.rule, "reason": selection.reason,
                  "folder": has_folder}
        try:
            _atomic_write(self.paths.run_dir / "output.json", json.dumps(record, indent=2) + "\n")
        except OSError as exc:
            self.trace("publish.error", {"where": "output.json", "error": clip(str(exc), 300)})
        self.trace("output.selected", {**record, "forced": forced})

    def _seed_library(self) -> None:
        """Copy the seed template library to `<data>/library` once. Two processes may start together: each copies to its own
        temp folder and the rename decides (the loser deletes its copy)."""
        target = self.paths.library_dir
        if target.exists():
            return
        seed = Path(__file__).resolve().parent.parent / "seed" / "library"
        if not seed.is_dir():
            return
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f".library.seed-{os.getpid()}")
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.copytree(seed, tmp)
        try:
            oslayer.replace(tmp, target)
        except OSError:
            shutil.rmtree(tmp, ignore_errors=True)
            if not target.exists():
                raise

    def _make_port(self) -> None:
        paths, task = self.paths, self.task
        overhead = overhead_atom_id(task.run_id)
        self.sink = EventUsageSink(self.writer, default_atom=overhead)
        try:
            if self.make_port is not None:
                self.port = self.make_port(sink=self.sink, mock=self.mock, task=task, paths=paths)
            elif self.mock:
                self.port = llm.ScriptedPort(usage_sink=self.sink)
            else:
                self.port = self._connector_port()
            if not self.mock:
                result = self.port.preflight()
                if not result.ok:
                    raise StartFailed(result.message or "the model is not available", EXIT_START_FAILED, chat=True)
        except StartFailed:
            raise
        except ModelError as exc:
            raise StartFailed(f"{type(exc).__name__}: {exc}", EXIT_START_FAILED, chat=True) from None
        self.meter = self._node_meter()
        self._watch_tools()
        llm.configure(self.port, mock=self.mock, base_tag=self._base_tag(), meter=self.meter, run_dir=self.paths.run_dir)      # D565: the folder a call that keeps its session runs below
        llm.bind_atom(overhead)                  # a call made before the first turn carries the run overhead key

    def _watch_tools(self) -> None:
        """MAN-14, D327: a node's router tells the host about each tool call (a name and a kind, a file's base name at most) and the host appends it to `tools.jsonl` in the run folder; the Conductor
        turns the file into audit rows when the node ends. Only for a run that is a node and a port that has a router: every other run is exactly as it was."""
        router = getattr(self.port, "router", None)
        if getattr(self.task, "node", None) is None or router is None or self.paths is None:
            return
        router.on_tool = ToolLog(log_path(self.paths.data_dir, self.task.run_id))       # outside the step's own folder (PB-6)

    def _node_meter(self) -> Optional["llm.NodeMeter"]:
        """The meter of a node of a multi-agent project (MAN-9, D272): its calls, dollars and wall time from the `node` block's caps, cumulative for the whole process. None for every run that is
        not a node: such a run sends the allowance it always sent (none)."""
        node = getattr(self.task, "node", None)
        if node is None:
            return None
        return llm.NodeMeter(max_calls=node.caps.calls, max_usd=None, wall_s=node.caps.wall_s)      # D489: its dollars are J2_STEP_USD, checked before every call (P70)

    def _base_tag(self) -> CallTag:
        """The tag every call of this process starts from. A run that is a node of a multi-agent project (the optional `node` block of `task.json`, D283) also says which node and
        what role, so every usage row, egress row and allowance of its calls can name it; any other run gets exactly the tag it always got."""
        task = self.task
        who = {"node_id": task.node.id, "node_role": task.node.role} if task.node is not None else {}
        return CallTag(run_id=task.run_id, dept_id=task.dept_id, task_id=task.task_id, **who)

    def _connector_port(self):
        try:
            from sutra_app.connectors.engine_port import make_port
        except ImportError as exc:
            raise StartFailed(f"the model connectors are not available ({exc})") from None
        node = getattr(self.task, "node", None)
        tools = tuple(node.tool_profile.split("+")) if node is not None and node.tool_profile != "none" else ()       # a node's granted app tools (MAN-8, D298)
        spec = PortSpec(mock=False, connector=self.task.connector, run_id=self.task.run_id, dept_id=self.task.dept_id,
                        task_id=self.task.task_id, data_dir=str(self.paths.data_dir), tools=tools, scope=tuple(node.scope) if node is not None else (), slots=bool(node is not None and node.slots),
                        node_tiers=tuple(node.tiers) if node is not None else (), node_commands=node.commands if node is not None else "none", node=node is not None, project_id=node.project_id if node is not None else "")
        return make_port(spec, usage_sink=self.sink)

    def _hooks_off(self, target: str, exc: BaseException) -> None:
        """The hook layer could not be built: the `publish.error` trace line and, for the owner, a `system` line in the chat."""
        reason = clip(f"{type(exc).__name__}: {exc}", 300)
        self.trace("publish.error", {"where": "hooks", "error": reason, "target": target})
        self._function_nodes_off = reason

    def _make_hooks(self, notify: Callable[[], None]):
        """`SUTRA_NODES=off` selects `EventHooks`; else the factory named by `SUTRA_HOOKS` (default: the function-node layer).
        An import error falls back to `EventHooks` with one `publish.error` trace line and, once the run exists, a `system`
        line "function nodes are off: <reason>"; a factory `ValueError` is 'could not start'."""
        try:
            validator = load_validator()
        except (ValueError, ImportError) as exc:
            raise StartFailed(f"records hook: {exc}") from None
        context_file = self.paths.run_dir / "node_context.json"

        def plain():
            return EventHooks(self.writer, notify, validator, context_file)

        if (os.environ.get("SUTRA_NODES") or "on").strip().lower() == "off":
            return plain()
        target = (os.environ.get("SUTRA_HOOKS") or DEFAULT_HOOKS).strip()
        try:
            if not _HOOK_RE.fullmatch(target):
                raise ImportError(f"SUTRA_HOOKS must look like package.module:function, not {target[:80]!r}")
            module, _, attr = target.partition(":")
            factory = getattr(importlib.import_module(module), attr)
        except (ImportError, AttributeError) as exc:
            self._hooks_off(target, exc)
            return plain()
        try:
            return factory(writer=self.writer, notify=notify, validator=validator, node_context_file=context_file, spec=self.task)
        except ValueError as exc:
            raise StartFailed(f"hooks: {exc}") from None
        except Exception as exc:  # noqa: BLE001
            self._hooks_off(target, exc)
            return plain()

    def _check_output_known(self, j2) -> None:
        """A pinned type that the engine does not have is dropped, and the planner chooses (D591, which amends D166). The test is the engine's own registry
        (`j2_types.names()`: J2's `types.json`, the local types, a registered capability type), never a list of names: a team's settings may pin a type a
        version ago had (the start page offered the document types until D472, a local type can be deleted), and a name that was never a type reads the same
        way, so the host cannot tell the two apart and does not try. It says so in one trace line and one line of the run's chat (`dropped_pin`), so a
        mistyped pin is seen, not silent. A follow-up of a run whose type is gone is left to the planner the same way."""
        chosen = self.selection.output if self.selection is not None else None
        known = j2.j2_types.names()
        if chosen is None or chosen in known:
            return
        followup = self.selection.rule == "followup"
        self.trace("output.unknown", {"output": chosen, "known": known, "action": "the team's planner chooses"})
        reason = ("the type of the earlier run no longer exists: the team's planner chooses" if followup else
                  f"{chosen} is not a type this version has: the team's planner chooses")
        if not followup:
            self.dropped_pin = chosen
        self.selection = type(self.selection)(None, "planner", reason)
        self.settings = self.settings.model_copy(update={"output": "auto"})
        os.environ.pop("J2_OUTPUT", None)
        try:
            _atomic_write(self.paths.settings_json, json.dumps(self.settings.model_dump(), indent=2) + "\n")
            _atomic_write(self.paths.run_dir / "output.json", json.dumps(
                {"choice": "auto", "output": None, "rule": self.selection.rule, "reason": self.selection.reason, "folder": self.has_folder}, indent=2) + "\n")
        except OSError as exc:
            self.trace("publish.error", {"where": "output.json", "error": clip(str(exc), 300)})

    def _make_run(self) -> None:
        from .publisher import HostHooks, StatePublisher           # these import J2: the environment is set by now
        task, paths = self.task, self.paths
        from .. import capabilities, j2
        capabilities.register(j2)                                  # D126: the engine's own outputs, before any J2Run exists
        self._check_output_known(j2)
        self.context = capabilities.EngineContext(task=task, settings=self.settings, paths=paths, data_dir=paths.data_dir,
                                                  selection=self.selection, has_folder=self.has_folder)
        capabilities.install(self.context)                         # the tag and progress hooks every model call of this process runs
        self.publisher = StatePublisher(self.writer, paths.run_dir)
        inner = self._make_hooks(self.publisher.notify)
        inner.reviewer = bool(self.settings.reviewer)              # P19 asks `review_enabled()`; the setting is the host's (D179)
        self.hooks = HostHooks(inner, self.publisher, self.context)
        self.run = j2.J2Run(run_dir=str(paths.run_dir), run_id=task.run_id[3:], hooks=self.hooks)
        self.context.run = self.run
        egress = getattr(getattr(self.port, "router", None), "egress", None)
        if egress is not None:                                     # D639: a prompt that holds a key file the run uses is a leak
            egress.known = lambda: file_secrets(shared_key_files(self.run))
        self.publisher.attach(self.run)
        self.hooks.run_started(task.model_dump())
        self.inbox = Inbox(paths.inbox, self.trace)

    # ---- steps 7 to 9: the seed, the first lines, the start ---------------------------------------------------------------
    def _seed(self) -> tuple[str, list[str]]:
        """('none' | 'rehydrated' | 'fresh', the system lines to post). Runs before any line of the host is posted."""
        from .. import rehydrate as rh            # the module J2Run.rehydrate uses: its RehydrateRefused is the one to catch
        task, paths = self.task, self.paths
        if not task.seed_from:
            return "none", []
        source = paths.runs_dir / task.seed_from
        if source.is_symlink() or not source.is_dir() or source == paths.run_dir:
            self.trace("seed.skipped", {"seed_from": task.seed_from, "reason": "not a run of this department"})
            return "fresh", []
        source = self._seed_with_work(source)
        seed = source.name
        resume = bool(task.resume)      # D694, D714: the owner's Continue (a later attempt that seeds from its own earlier attempt); only the line differs (D787)
        try:
            self.run.rehydrate(str(source))
        except rh.RehydrateRefused as refused:
            self.trace("seed.refused", {"seed_from": seed, "reason": refused.reason})
            self._copy_seed_files(source, paths.upstream_dir / seed)
            return "fresh", [rh.fresh_line(seed, refused.reason)]
        return "rehydrated", [(rh.resuming_line if resume else rh.continuing_line)(seed)] + self._start_from_folder()

    def _seed_with_work(self, source: Path) -> Path:
        """D787: a run that ended before it had a charter and workflows (stopped at its first question or while planning) holds no
        work to continue, so the follow-up continues the run that one came from (its own `seed_from`), back along the chain until a
        run has both. Only runs of this department, never a link, never this run; the chain is followed at most 20 steps."""
        def has_work(run: Path) -> bool:
            return (run / "goal.json").is_file() and (run / "workflows.json").is_file()

        start, seen = source, {source}
        for _ in range(20):
            if has_work(source):
                break
            try:
                back = json.loads((source / "task.json").read_text(encoding="utf-8")).get("seed_from")
            except (OSError, ValueError, AttributeError):
                break
            if not isinstance(back, str) or not back or back != Path(back).name:
                break
            earlier = self.paths.runs_dir / back
            if earlier in seen or earlier.is_symlink() or not earlier.is_dir() or earlier == self.paths.run_dir:
                break
            seen.add(earlier)
            source = earlier
        if not has_work(source):
            return start          # no run on the chain has work: the first one is refused in its own words
        if source != start:
            self.trace("seed.walked", {"seed_from": start.name, "continues": source.name})
        return source

    def _start_from_folder(self) -> list[str]:
        """Named projects, R2.2: a continued run starts from the files Sutra wrote into the team's own folder (its manifest), so an edit the
        owner made by hand there is what the team works on. With edit access the manifest takes those bytes as Sutra's, so the run's changes
        can be written back at its end. A team with no folder of its own, or one that cannot be used, starts from the earlier run as before."""
        try:
            from sutra_app.connectors.workdir import WorkFolder
            from . import export
            grant = WorkFolder(self.paths.data_dir, dept_id=self.task.dept_id).grant() if self.task.dept_id else None
            if grant is None:
                return []
            edited = export.import_from_folder(Path(str(grant)), self.paths.run_dir, rebase=bool(getattr(grant, "edit", False)))
        except Exception as exc:  # noqa: BLE001 - the folder is a courtesy here: the run still starts from the earlier run
            self.trace("seed.folder", {"error": clip(f"{type(exc).__name__}: {exc}", 300), "edited": []})
            return []
        self.trace("seed.folder", {"folder": str(grant), "edited": edited[:50], "count": len(edited)})
        if not edited:
            return []
        from .. import rehydrate as rh
        rh.folder_version(self.run)      # D776: the version the checks read is the folder with the owner's edits
        shown = ", ".join(edited[:10]) + (f" and {len(edited) - 10} more" if len(edited) > 10 else "")
        return [f"Starting from your edits in {grant}: {shown}"]

    def _copy_seed_files(self, source: Path, dest: Path) -> None:
        """The old run's site, documents, deliverables and key records go to `upstream/<old run id>/` (symbolic links are never followed)."""
        def copy(src: Path, rel: str) -> None:
            if src.is_symlink() or not src.is_file() or src.stat().st_size > UPSTREAM_MAX_BYTES:
                return
            target = dest / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, target)

        try:
            for entry in sorted(source.iterdir(), key=lambda p: p.name):
                if entry.name in HOST_FILES or entry.is_symlink():
                    continue
                if entry.is_file() and (entry.name in SEED_FILES or entry.suffix in SEED_SUFFIXES):
                    copy(entry, entry.name)
                elif entry.is_dir() and entry.name in SEED_TREES:
                    for sub in sorted(entry.rglob("*")):
                        if not any(part.is_symlink() for part in [sub, *sub.parents][: len(sub.relative_to(entry).parts) + 1]):
                            copy(sub, str(sub.relative_to(source)))
            try:      # D732: and its deliverables, whatever their type: a page's out/, an agent's folder (what the export ships)
                rows = json.loads((source / "artifacts.json").read_text(encoding="utf-8")).get("rows") or []
            except (OSError, ValueError, AttributeError):
                rows = []
            for rel in deliverable_files(source, rows):
                copy(source / rel, rel)
        except OSError as exc:
            self.trace("seed.refused", {"seed_from": self.task.seed_from, "reason": f"files not copied: {exc}"})

    def _upstream_line(self) -> Optional[str]:
        """Copy each upstream file to `upstream/<run id>/` and list them in one line. A path that is absolute, holds `..`, runs
        through a symbolic link or leaves the upstream run's folder is refused (one `upstream.skipped` trace line)."""
        parts = []
        for entry in self.task.upstream:
            run_id = entry.get("run_id")
            dept_id = entry.get("dept_id") or self.paths.dept_id
            if not run_id:
                continue
            root = self.paths.data_dir / "departments" / dept_id / "runs" / run_id
            copied = []
            for rel in entry.get("files") or []:
                reason = self._copy_upstream_file(root, run_id, rel)
                if reason:
                    self.trace("upstream.skipped", {"run_id": run_id, "file": clip(str(rel), 200), "reason": reason})
                else:
                    copied.append(rel)
            if copied:
                parts.append(f"{entry.get('title') or run_id} (run {run_id}): {', '.join(copied)}")
        if not parts:
            return None
        return clip("Earlier work from other teams is in upstream/<run id>/ for reference. " + "; ".join(parts), 1500)

    def _copy_upstream_file(self, root: Path, run_id: str, rel: Any) -> Optional[str]:
        """None when the file was copied, else why not."""
        if not isinstance(rel, str) or not rel or "\x00" in rel:
            return "not a file path"
        pure = PurePosixPath(rel)
        if pure.is_absolute() or ".." in pure.parts or any(part in ("", ".") for part in rel.split("/")[:-1]):
            return "absolute or '..' path"
        if root.is_symlink() or not root.is_dir():
            return "the upstream run folder does not exist"
        current = root
        for part in pure.parts:
            current = current / part
            if current.is_symlink():
                return "a symbolic link"
        try:
            if not current.is_file():
                return "not a file"
            if current.stat().st_size > UPSTREAM_MAX_BYTES:
                return "larger than 20 MB"
            if os.path.commonpath([os.path.realpath(current), os.path.realpath(root)]) != os.path.realpath(root):
                return "leaves the run folder"
            target = self.paths.upstream_dir / run_id / pure
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(current, target)
        except OSError as exc:
            return f"cannot be copied: {exc}"
        return None

    def _serve(self) -> int:
        task, run = self.task, self.run
        seed, lines = self._seed()
        self.writer.emit(run_started_event(pid=os.getpid(), mock=self.mock, seed=seed))
        self.heartbeat = Heartbeat(self.writer, heartbeat_interval())
        self.heartbeat.start()                     # the first beat follows run.started at once
        said_of_template = self._take_run_template(seed)          # before any line is posted: J2 refuses once the chat has a line
        if self.selection is not None:
            from ..capabilities.select import chat_line
            said = chat_line(self.selection, self.has_folder)
            if said:                                   # project work only: any other selection posts nothing, so existing runs are unchanged
                lines.append(said)
        if self.dropped_pin:
            lines.append(f"The kind of result {self.dropped_pin} in your settings is not one this version has, so the team chose the kind itself.")
        if said_of_template:
            lines.append(said_of_template)
        if self._function_nodes_off:
            lines.append(f"function nodes are off: {self._function_nodes_off}")
        if self.unfenced:
            lines.append(UNFENCED_LINE)                 # D574: said once, in the run's own feed, only for a run that really ran without the sandbox
        if task.framing.strip():
            lines.append(f"Context from the team lead: {task.framing.strip()}")
        upstream = self._upstream_line()
        if upstream:
            lines.append(upstream)
        for line in lines:
            run.post("system", line)
        self._install_handlers()
        self.publisher.publish(force=True)
        self.publisher.start()
        self._start_folder_watch()                  # before the first message starts the work: nothing has changed the folder yet
        if not run.user_says(task.user_text):
            raise RuntimeError("the run did not take the first message")
        while True:
            code = self._tick()
            if code is not None:
                return code
            self._terminate.wait(TICK_S)

    # ---- a run template named by the request (D182) ------------------------------------------------------------------------------------
    def _take_run_template(self, seed: str) -> Optional[str]:
        """The task may name a run template (`J2_RUN_TEMPLATE`, with `J2_RUN_TEMPLATE_WORKFLOWS`: `all` or a comma list), which the page's "Use whole
        template" and "Use selected workflows" links send. Called after `run.started` and before the first line is posted, because
        `J2Run.set_run_template` is False once the chat has a line. A follow-up (any seed) ignores both keys: the earlier run's plan is the plan.

        Returns None when the task names none, else the one `system` line for the chat ONLY when the template was not used ("The run template <id>
        was not used: <reason>; the team starts from scratch."); a used template speaks through J2's own chat line. A refusal is never a refused
        start: the run goes on from scratch, and one `run_template.requested` trace line keeps the choice and the answer."""
        named = self.task.settings.get("J2_RUN_TEMPLATE")
        if not named or self.task.seed_from or seed != "none":
            return None
        wanted = named if is_run_template_id(named) else None
        keys = run_template_keys(self.task.settings.get("J2_RUN_TEMPLATE_WORKFLOWS", "all"))
        label = named if wanted else "that name"
        if wanted is None:
            why = "it is not a run template id"
        elif keys is None:
            why = "the list of workflows is not valid"
        elif not self.settings.effective().run_templates:
            why = "run templates are switched off in this team's settings"
        else:
            why = None
            try:
                from .. import j2_template_lib
                if j2_template_lib.get_run_template(wanted) is None:
                    why = "the library has no run template with that id"
            except Exception as exc:  # noqa: BLE001 - the library never blocks a start
                why = f"the library could not be read ({type(exc).__name__})"
        taken = False
        if why is None:
            try:
                taken = bool(self.run.set_run_template(wanted, keys or None))
            except Exception as exc:  # noqa: BLE001
                why = f"the engine could not take it ({type(exc).__name__})"
            else:
                why = None if taken else "the engine did not take it"
        self.trace("run_template.requested", {"id": clip(str(named), 80), "workflows": clip(str(self.task.settings.get("J2_RUN_TEMPLATE_WORKFLOWS", "all")), 200),
                                              "taken": taken, "why": why})
        return None if taken else f"The run template {label} was not used: {why}; the team starts from scratch."

    # ---- what the run leaves for the owner (D135) -------------------------------------------------------------------------------
    def _delivers(self) -> bool:
        """Does the run's output leave a file the owner reads (`OutputSpec.deliver`)? Only the project output says so today."""
        out = getattr(self.run, "out", None)
        return bool(isinstance(out, dict) and out.get("deliver"))

    def _owner_grant(self):
        """The team's working folder (else the app-wide one) with the owner's access as it is now, or None (the same store the router reads per call)."""
        from sutra_app.connectors.workdir import WorkFolder
        return WorkFolder(self.paths.data_dir).team_grant(self.task.dept_id)

    def _start_folder_watch(self) -> None:
        """The baseline of the owner's working folder (`folder_watch.FolderWatch`, git, never an agent), taken once before the work starts, for an output
        that leaves a deliverable. Nothing is said when there is nothing to read: no folder, no git work tree, git missing or slow."""
        if not self._delivers():
            return
        try:
            from .folder_watch import FolderWatch
            self.folder_watch = FolderWatch.start(self._owner_grant())
        except Exception as exc:  # noqa: BLE001 - the run never fails for a list the owner did not ask for
            self.folder_watch = None
            self.trace("publish.error", {"where": "folder watch", "error": clip(f"{type(exc).__name__}: {exc}", 300)})
            return
        if self.folder_watch is not None:
            self.trace("folder_watch.started", {"entries": len(self.folder_watch.before), "edit": self.folder_watch.edit_at_start})

    def _write_deliverable(self) -> None:
        """`deliverable.json`, once, before `run.ended` and whatever the end was (done, stopped, crashed): which file the run delivered and, when the
        folder watch could read git at both ends, what changed in the owner's folder. The server reads it when it applies `run.ended` and posts the
        report and the list to the team's chat. An output that leaves no deliverable writes nothing; a failure here is a trace line, never a failed end."""
        if self.run is None or self._deliverable_written:
            return
        self._deliverable_written = True
        try:
            if not self._delivers():
                return
            out = self.run.out
            record: dict[str, Any] = {"schema": "deliverable/1", "output": str(self.run.output), "file": out.get("file"),
                                      "label": clip(f"{out.get('label') or ''} {out.get('noun') or ''}".strip(), 80)}
            if self.folder_watch is not None:
                grant = self._owner_grant()
                node = getattr(self.task, "node", None) is not None
                changes = self.folder_watch.finish(bool(getattr(grant, "edit", False)), full=node)
                if changes is not None:
                    every = changes.pop("all", None)
                    if every is not None:                                             # a node's whole list, up to 5000 paths, for the server's scope check (the hand-off names the first 100)
                        _atomic_write(self.paths.run_dir / CHANGES_FILE, json.dumps({"schema": "changes/1", "files": every}, ensure_ascii=False) + "\n")
                    record["changes"] = changes
                    self.trace("folder_watch.finished", {"files": len(changes["files"]), "more": changes["more"]})
            _atomic_write(self.paths.run_dir / "deliverable.json", json.dumps(record, indent=2, ensure_ascii=False) + "\n")
        except Exception as exc:  # noqa: BLE001
            self.trace("publish.error", {"where": "deliverable.json", "error": clip(f"{type(exc).__name__}: {exc}", 300)})

    # ---- one tick ---------------------------------------------------------------------------------------------------------
    def _tick(self) -> Optional[int]:
        run = self.run
        if self._terminate.is_set():
            return self._stop_run(TERM_OUTCOME, EXIT_TERM)
        stop = self.inbox.poll()
        if stop is not None:
            self.trace("inbox.stop", {"n": stop.n})
            return self._stop_run(STOP_OUTCOME, EXIT_OK)
        self._watch_thread()
        self.inbox.deliver(run)
        self._wake(run)
        self._meter_sync(run)
        if self._finished():
            stop = self.inbox.poll()                  # one more look before the run is declared over
            self.inbox.deliver(run)
            if stop is not None:
                self.trace("inbox.stop", {"n": stop.n, "late": True})
            if self._finished():
                return self._end_normally()
        return None

    def _wake(self, run) -> None:
        """D507, D508 (P83, P84): a pause with a time (a wait, or a question to remind) goes on when its time is up; the run decides."""
        wake = getattr(run, "wake", None)
        if wake is None:
            return
        try:
            if wake():
                self.trace("run.woke", {"kind": "pause timer"})
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "wake", "error": clip(f"{type(err).__name__}: {err}", 300)})

    def _meter_sync(self, run) -> None:
        """D610: the node's wall clock does not run while the run waits for the Requester (a question, or P83's wait). A run waits when it holds a pause and has stopped working (`status` is `waiting`);
        a pause that lets the run go on with other work (P84's reminder keeps `paused` set but the run is `running`) is not a wait. `NodeMeter.begin` also resumes, so a model call never starts on a paused meter."""
        meter = self.meter
        if meter is None:
            return
        if run.paused and run.status != "running":
            meter.pause()
        else:
            meter.resume()

    def _finished(self) -> bool:
        run = self.run
        return run.status == "waiting" and not run.paused and not run.lock.locked() and not len(self.inbox)

    def _watch_thread(self) -> None:
        """A run thread that dies without finishing (SystemExit, or an exception `_run_safe` did not catch) leaves the status
        `running`: the thread excepthook records the exception; a silent death is seen as `running` with a free run lock."""
        run = self.run
        if run.status != "running":
            self._dead_since = None
            self._thread_exc = None
            return
        if self._thread_exc is not None:
            return self._crash(self._thread_exc)
        if run.lock.locked():
            self._dead_since = None
            return
        now = time.monotonic()
        if self._dead_since is None:
            self._dead_since = now
        elif now - self._dead_since >= DEAD_THREAD_GRACE_S:
            self._crash(RuntimeError("the run thread ended without finishing"))

    def _crash(self, exc: BaseException) -> None:
        """Path c of F7: set what `_run_safe` would have set, so the run ends as crashed."""
        run = self.run
        message = clip(f"{type(exc).__name__}: {exc}", 300)
        self.trace("thread.died", {"error": message})
        run.error = message
        for step in (lambda: run.post("system", f"Stopped: {message}"),
                     lambda: self.hooks.run_error("internal", message)):
            try:
                step()
            except Exception as err:  # noqa: BLE001
                self.trace("publish.error", {"where": "crash", "error": clip(f"{type(err).__name__}: {err}", 300)})
        run.outcome = f"Crashed: {message}"
        try:
            run._write_summary()
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "crash summary", "error": clip(f"{type(err).__name__}: {err}", 300)})
        run.turn, run.status = None, "waiting"
        self._thread_exc, self._dead_since = None, None
        try:
            run._run_status()
        except Exception:  # noqa: BLE001
            pass

    # ---- the ends ---------------------------------------------------------------------------------------------------------
    def _end_normally(self) -> int:
        run = self.run
        status = outcome_status(run.outcome)
        code = None
        outcome = run.outcome or ""
        if status == "crashed":
            code = getattr(self.hooks, "error_code", None) or "internal"
            said = self._permission_said(getattr(run, "error", None) or outcome)       # the computer refused a file: the outcome starts with the word the orchestrator reads (MAN-15)
            if said and not outcome.startswith(NEEDS_PERMISSION):
                outcome = f"{said}. {outcome}"
        self._conclude(status, outcome, code)
        return EXIT_OK

    def _stop_run(self, outcome: str, exit_code: int) -> int:
        """A stop line or SIGTERM (F5): `stopping` is set before the port is closed, so nothing waits on a model; the run
        thread is given a few seconds; the outcome and `summary.json` say stopped; one more publish; `run.ended{stopped}`."""
        run = self.run
        self.stopping.set()
        try:
            run.stopping = True                    # J2Run's crash path skips the reviewer call and the report when it reads this
        except Exception:  # noqa: BLE001
            pass
        self._close_port()
        deadline = time.monotonic() + STOP_WAIT_S
        while time.monotonic() < deadline and (run.status == "running" or run.lock.locked()):
            time.sleep(0.02)
        run.error = None
        run.outcome = outcome
        try:
            run.post("system", outcome + ".")
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "stop post", "error": clip(f"{type(err).__name__}: {err}", 300)})
        run.turn, run.paused, run.status, run.done = None, None, "waiting", True
        self._abandon_open_atoms()
        self._write_stopped_summary(outcome)
        self._write_stopped_report()
        self._conclude("stopped", outcome, None)
        return exit_code

    def _abandon_open_atoms(self) -> None:
        """A stop or SIGTERM sends no `run_status` hook, so the layer is told here: no atom is open at `run.ended`. The plain
        `EventHooks` have no atoms and no such method."""
        abandon = getattr(self.hooks, "abandon_open", None)
        if abandon is None:
            return
        try:
            abandon("stopped")
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "abandon_open", "error": clip(f"{type(err).__name__}: {err}", 300)})

    def _write_stopped_report(self) -> None:
        """D511: report.json and report.md (the run's Report) say the run stopped. They were written only at a pause or the end,
        so after a stop they kept the last pause's outcome and counts while summary.json said stopped."""
        try:
            self.run._save_report(self.run._metrics(), {"verdict": "Stopped before the end, so the reviewer did not run."})
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "stop report", "error": clip(f"{type(err).__name__}: {err}", 300)})

    def _write_stopped_summary(self, outcome: str) -> None:
        try:
            self.run._write_summary()              # code only; the outcome starts with "Stopped", so its status is stopped
            return
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "stop summary", "error": clip(f"{type(err).__name__}: {err}", 300)})
        path = self.paths.run_dir / "summary.json"
        try:
            summary = json.loads(path.read_text(encoding="utf-8"))
            summary = summary if isinstance(summary, dict) else {}
        except (OSError, ValueError):
            summary = {"run": self.run.run_id}
        try:
            _atomic_write(path, json.dumps({**summary, "status": "stopped", "outcome": outcome}, indent=2, ensure_ascii=False))
        except OSError as err:
            self.trace("publish.error", {"where": "stop summary file", "error": clip(str(err), 300)})

    def _conclude(self, status: str, outcome: str, code: Optional[str]) -> None:
        """The reviewer is awaited (capped), then the final publish and `run.ended`: the publisher and the heartbeat are stopped first, so
        nothing follows it."""
        self.inbox.close()
        self._join_reviewer()                      # D179: the run folder must be stable before anything collects, publishes or closes the writer
        self.publisher.stop()
        from . import finish
        reached = getattr(getattr(self, "meter", None), "reached", None)
        if reached and status != "stopped":                            # the node used up its allowance: it FAILED, whatever J2 would have called the run (D321 a); the outcome says which one in plain words
            status = "crashed"
            outcome = llm.cap_outcome(reached, self.meter.limit_words(reached))      # D610: which limit, and its value
        self.ended_status, self.ended_outcome = status, outcome        # what the `handoff` step of a node's run says (MAN-6)
        finish.run_steps(self, status)             # D142, D143: the steps of a run that ended well; the heartbeat still beats
        self.heartbeat.stop()
        try:
            self.publisher.final()
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "final", "error": clip(f"{type(err).__name__}: {err}", 300)})
        self._emit_ended(status, clip(outcome, 2000), code)

    def _join_reviewer(self) -> None:
        """J2 writes `report.json`, `report.md` and `artifacts.json` once more when the reviewer's notes arrive, from a thread it does not name or
        offer to join (`J2Run.review_thread`). Wait for it for at most `reviewer_wait` seconds, with the publisher and the heartbeat still running
        (a stop or SIGTERM waits no longer than a stop does: the port is closed, so the call ends). A reviewer that is still going after that is
        discarded: bumping `report_gen` makes J2's own `_review_later` save nothing, the placeholder stays in the report, and one `reviewer.late`
        trace line says so. Nothing is written for the run after `run.ended`."""
        run = self.run
        thread = getattr(run, "review_thread", None)
        if thread is None or not thread.is_alive():
            return
        wait = float(self.settings.reviewer_wait) if self.settings is not None else 0.0
        if self.stopping.is_set():
            wait = min(wait, STOP_WAIT_S)
        started = time.monotonic()
        if wait > 0:
            thread.join(wait)
        if not thread.is_alive():
            return
        run.report_gen = getattr(run, "report_gen", 0) + 1       # J2: `if gen == self.report_gen: self._save_report(...)`
        self._reviewer_late = True
        self.trace("reviewer.late", {"waited": round(time.monotonic() - started, 3), "reviewer_wait": wait,
                                     "result": "discarded: the report keeps its placeholder"})
        thread.join(REVIEWER_SETTLE_S)

    def _close_port(self) -> None:
        try:
            if self.port is not None:
                self.port.close()
        except Exception as err:  # noqa: BLE001
            self.trace("publish.error", {"where": "port.close", "error": clip(f"{type(err).__name__}: {err}", 300)})

    # ---- signals and threads --------------------------------------------------------------------------------------------
    def _install_handlers(self) -> None:
        self._saved_hook = threading.excepthook

        def hook(args):
            if args.thread is not None and args.thread.name.startswith("sutra-"):
                return self._saved_hook(args)
            if args.thread is not None and args.thread is getattr(self.run, "review_thread", None):
                # J2's reviewer thread is not the run: its failure (a write after the host closed its writer, a bad report) is a trace line and a
                # stderr traceback, never a crashed run (`_save_report` is outside the thread's own try, D179)
                self.trace("reviewer.error", {"error": clip(f"{type(args.exc_value).__name__}: {args.exc_value}", 300), "late": self._reviewer_late})
                return self._saved_hook(args)
            self._thread_exc = args.exc_value
            self._saved_hook(args)

        threading.excepthook = hook
        if threading.current_thread() is threading.main_thread():
            self._saved_sigterm = signal.signal(signal.SIGTERM, self.request_termination)

    def request_termination(self, *_args) -> None:
        """SIGTERM: close the model port now (that kills child CLIs and wakes a run thread that waits on a model); the main
        loop then ends the run as stopped and exits 143."""
        self.stopping.set()
        self._close_port()
        self._terminate.set()

    def _cleanup(self) -> None:
        if self._saved_hook is not None:
            threading.excepthook = self._saved_hook
            self._saved_hook = None
        if self._saved_sigterm is not None and threading.current_thread() is threading.main_thread():
            signal.signal(signal.SIGTERM, self._saved_sigterm)
            self._saved_sigterm = None
        if self.inbox is not None:
            self.inbox.close()
        if self.publisher is not None:
            self.publisher.stop()
        if self.heartbeat is not None:
            self.heartbeat.stop()
        self._close_port()
        if self.writer is not None:
            self.writer.close()
