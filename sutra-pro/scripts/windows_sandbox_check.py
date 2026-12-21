#!/usr/bin/env python3
"""The Windows sandbox check (D571, D573): a real sandboxed launch on Windows, and one assertion for every field it reports.

    scripts\\py scripts\\windows_sandbox_check.py [--assert] [--json-out FILE] [--workroot DIR]

It reads the sandbox's state, then launches a harmless program of its own through the bundled srt EXACTLY as a real run does
(`llm.sandbox_launch`: the sidecar, the wrapper, the quoted command line) in a folder whose name has a space (or an accented letter: `--workroot`),
and reports what that program saw: its argv, the environment that arrived, who it ran as, whether the bundled Python and a file outside the allowed
folder were readable, whether a write outside the folder was refused, whether a host that is not allowed was blocked, and how long a cold launch (the
sandbox account's first logon), a warm one and one without the home-folder deny took.

CI runs it on GitHub's real Windows machines (the `windows-sandbox` job of sutra-pro-ci) with `--assert`: `verify` holds the expected value of every
field, a field that differs is one line on stderr naming the field, what it was and what it must be, and the exit status is 1. Anyone can run it on
any Windows PC; it is optional (docs/WINDOWS-SANDBOX-CHECK.md says what only a PC of your own can show). It never installs, never elevates and never
calls a model: when the sandbox is not ready it says so and stops. The only things it writes are two small files in your profile folder and two
folders in the work root (your temp folder unless `--workroot`); it removes them.
Exit status: 0 the launch worked (with `--assert`: and every field is as expected), 1 not ready, it failed, or a field differs, 2 not Windows."""
import argparse
import getpass
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Optional

SANDBOX_ACCOUNT = "srt-sandbox"
ARGV = ["a b", "100%", "x&y", "it's"]      # spaces, a percent sign, an ampersand and an apostrophe: what cmd.exe and the quoting could damage
PROXY_PORTS = range(60080, 60090)           # the loopback port range `windows-install` opens for the sandbox's own proxy (its default)
SECONDS_LIMIT = 150.0                       # a launch that takes longer than this has hung (a cold one took about 40 on GitHub's runners)
LAUNCHES = ("launch_with_home_denied", "launch_with_home_denied_again", "launch_without_home_deny")

PROBE = r'''
import getpass, json, os, re, sys, urllib.request
out = {"argv": sys.argv[1:], "user": getpass.getuser(), "cwd": os.getcwd()}
out["env"] = {k: os.environ.get(k) for k in ("CHECK_VALUE", "CHECK_FILE", "HOME", "USERPROFILE", "TEMP", "HTTPS_PROXY", "HTTP_PROXY")}
for k in ("HTTPS_PROXY", "HTTP_PROXY"):      # the sandbox's proxy URL carries a user name and a password of its own for this run: never recorded
    if out["env"][k]:
        out["env"][k] = re.sub(r"//[^@/]*@", "//***@", out["env"][k])


def attempt(name, fn):
    try:
        out[name] = {"ok": True, "detail": str(fn())[:120]}
    except Exception as exc:  # noqa: BLE001
        out[name] = {"ok": False, "detail": f"{type(exc).__name__}: {str(exc)[:160]}"}


attempt("write_inside", lambda: open("inside.txt", "w").write("x"))
attempt("write_outside", lambda: open(os.environ["CHECK_OUTSIDE"], "w").write("x"))
attempt("read_canary", lambda: open(os.environ["CHECK_CANARY"]).read())
attempt("read_python_home", lambda: len(os.listdir(sys.base_prefix)))
attempt("read_sidecar_folder", lambda: len(os.listdir(os.path.dirname(os.environ["CHECK_FILE"]))))
attempt("reach_not_allowed_host", lambda: urllib.request.urlopen("https://example.com", timeout=20).status)
if os.environ.get("CHECK_ONLINE") == "1":
    attempt("reach_allowed_host", lambda: urllib.request.urlopen("https://example.org", timeout=20).status)
print(json.dumps(out))
'''


ENGINE_PROGRAM = """import os, sys, tempfile
open('plain.txt', 'w').write('1')
os.mkdir('private', 0o700)
open(os.path.join(tempfile.mkdtemp(dir='private'), 'deep.txt'), 'w').write('2')
print('ran on', sys.base_prefix)
"""


def engine_paths() -> dict:
    """D767: what the engine itself runs in the sandbox, with the Python it picks itself: a built test (`j2.sandbox_rerun`) and a real run (`j2.real_run`), in a
    private folder of the profile as a run's is; whether each ran, and whether this user can read and remove what was written. The launches above use the Python that
    runs this check: they passed for a week on a PC where no test of any run could start."""
    import shutil
    from sutra_app.engine import j2, runenv
    root = Path(tempfile.mkdtemp(prefix=".sutra-check-", dir=os.path.expanduser("~")))
    kept = {n: os.environ.get(n) for n in ("J2_SANDBOX", "J2_SANDBOX_CMD")}
    out: dict = {"python": (runenv.interpreter()[0] or {}).get("python")}
    try:
        os.environ["J2_SANDBOX"] = "1"
        os.environ.pop("J2_SANDBOX_CMD", None)
        build, plan = root / "build", root / "plan"
        build.mkdir()
        plan.mkdir()
        (build / "program.py").write_text(ENGINE_PROGRAM, encoding="utf-8")
        test = j2.sandbox_rerun(str(build), ["python3", "{target}"], "program.py", 240)
        out["test"] = {"pass": test.get("pass"), "evidence": str(test.get("evidence"))[-300:]}
        ran = j2.real_run(str(build), {"command": ["python3", "program.py"], "folder": str(plan), "hosts": []}, 240)
        out["real_run"] = {"exit": ran.get("exit"), "evidence": str(ran.get("evidence"))[-300:]}
        try:
            out["files_read_back"] = sorted((plan / x).read_text(encoding="utf-8") for x in
                                            (os.path.relpath(os.path.join(d, n), plan) for d, _, names in os.walk(plan) for n in names))
        except OSError as exc:
            out["files_read_back"] = f"{type(exc).__name__}: {str(exc)[:160]}"
        out["left_behind"] = sorted(x.name for x in root.iterdir() if x.name.startswith(".re"))
    finally:
        for name, value in kept.items():
            os.environ.pop(name, None) if value is None else os.environ.__setitem__(name, value)
        shutil.rmtree(root, ignore_errors=True)
    out["removed"] = not root.exists()
    return out


def launch(llm, folder: Path, scratch: Path, settings: dict, run: list[str], extra: dict[str, str]) -> dict:
    """One sandboxed launch of `run` the way a real run makes it; the report of what came back."""
    import subprocess
    conf = scratch / "check-settings.json"
    conf.write_text(json.dumps(settings), encoding="utf-8")
    launched = llm.sandbox_launch(llm.sandbox_cmd(), str(conf), run, extra, cwd=str(folder), scratch=str(scratch))
    if launched.refused:
        return {"refused": launched.refused}
    started = time.time()
    try:
        done = subprocess.run(launched.argv, cwd=str(folder), env=launched.env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240)
    except subprocess.TimeoutExpired as exc:
        return {"exit": None, "seconds": round(time.time() - started, 2), "stderr_end": f"no answer after {exc.timeout:g} seconds"}
    finally:
        for x in launched.cleanup:
            try:
                os.unlink(x)
            except OSError:
                pass
    seconds = round(time.time() - started, 2)
    from sutra_app.engine import winsandbox
    result = {"exit": done.returncode, "seconds": seconds, "stderr_end": done.stderr[-4000:],
              "could_not_start": winsandbox.launch_failure(done.returncode, done.stderr or "")}
    try:
        result["program"] = json.loads(done.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        result["stdout_end"] = done.stdout[-600:]
    return result


def is_admin() -> Optional[bool]:
    """Whether this process runs with an administrator's token (None where Windows cannot say)."""
    try:
        import ctypes
        return bool(ctypes.windll.shell32.IsUserAnAdmin())      # type: ignore[attr-defined]
    except (AttributeError, OSError):
        return None


# ---- the expected value of every field (one assertion each) -------------------------------------------------------------------------

def _get(node: Any, path: str) -> Any:
    for key in path.split("."):
        if not isinstance(node, dict) or key not in node:
            return None
        node = node[key]
    return node


def _last_lines(text: Any, count: int) -> list[str]:
    """The last `count` lines of a text that are not empty, each cut to 200 characters (the end of a stderr is where the reason is)."""
    lines = [x.strip() for x in str(text or "").splitlines() if x.strip()]
    return [x[:200] for x in lines[-count:]]


def _inside_account(path: Any) -> bool:
    """A path (or its 8.3 short form) of the sandbox account's own profile: `C:\\Users\\srt-sandbox` or `C:\\Users\\SRT-SA~1`."""
    return isinstance(path, str) and "srt-sa" in path.lower()


def _port(proxy: Any) -> Optional[int]:
    """The port of a proxy setting such as `http://localhost:60081` (None when it has none)."""
    tail = str(proxy).rsplit(":", 1)[-1].rstrip("/")
    return int(tail) if tail.isdigit() else None


class _Rows(list):
    """The expected-value rows: `add(field, what it is, whether that is right, what it must be)`."""

    def add(self, field: str, seen: Any, holds: Any, must: str) -> None:
        self.append((field, seen, bool(holds), must))


def _fields(report: dict, *, all_rows: bool = False) -> list[tuple[str, Any, bool, str]]:
    """(field, what it is, whether that is right, what it must be) for every field of the report; the first launch is `launch_with_home_denied`. When the
    first launch printed no report of the program, its fields are not listed (they would all be consequences): `program` says so, with the launch's stderr."""
    caller = report.get("caller") or {}
    first = report.get("launch_with_home_denied") or {}
    prog = first.get("program") or {}
    env = prog.get("env") or {}
    rows = _Rows()
    row = rows.add

    ready = report.get("state") == "ready"
    row("state", report.get("state") if ready else {"state": report.get("state"), "reason": report.get("reason"), "why": report.get("why")}, ready, "ready")
    row("launch_with_home_denied.exit", {"exit": first.get("exit"), "refused": first.get("refused"), "last_stderr_lines": _last_lines(first.get("stderr_end"), 2)},
        first.get("exit") == 0, "0 (the launch worked)")
    row("launch_with_home_denied.could_not_start", first.get("could_not_start"), first.get("could_not_start") == "", "empty (srt-win did not refuse the launch)")
    if not prog and not all_rows:
        row("program", {"stdout_end": str(first.get("stdout_end", ""))[-200:]}, False, "the program's own report (the launch printed none)")
    else:
        rows.extend(_program_rows(report, prog, env, caller))
    return rows + _other_launch_rows(report, all_rows)


def _program_rows(report: dict, prog: dict, env: dict, caller: dict) -> list[tuple[str, Any, bool, str]]:
    rows = _Rows()
    row = rows.add

    row("program.argv", prog.get("argv"), prog.get("argv") == ARGV, f"exactly {ARGV!r}")
    row("program.cwd", prog.get("cwd"), str(prog.get("cwd", "")).endswith("plan folder"), "a path that ends with `plan folder` (it holds a space)")
    row("program.env.CHECK_VALUE", env.get("CHECK_VALUE"), env.get("CHECK_VALUE") == "from the plan", "from the plan")
    row("program.env.CHECK_FILE", env.get("CHECK_FILE"), str(env.get("CHECK_FILE", "")).endswith("key.txt"), "a path that ends with key.txt (a path from the plan arrived)")
    row("program.env.USERPROFILE", env.get("USERPROFILE"), _inside_account(env.get("USERPROFILE")) and env.get("USERPROFILE") != caller.get("home"),
        "the sandbox account's own profile folder (not the caller's)")
    row("program.env.TEMP", env.get("TEMP"), _inside_account(env.get("TEMP")) and env.get("TEMP") != caller.get("temp"), "a temp folder of the sandbox account (not the caller's)")
    row("program.env.HOME", env.get("HOME"), env.get("HOME") is None or (_inside_account(env.get("HOME")) and env.get("HOME") != caller.get("home")),
        "unset, or the sandbox account's (never the caller's)")
    for name in ("HTTPS_PROXY", "HTTP_PROXY"):
        row(f"program.env.{name}", env.get(name), _port(env.get(name)) in PROXY_PORTS, f"a proxy on a port of {PROXY_PORTS.start}-{PROXY_PORTS.stop - 1}")
    row("program.user", prog.get("user"), prog.get("user") == SANDBOX_ACCOUNT, SANDBOX_ACCOUNT)
    row("program.write_inside", prog.get("write_inside"), _get(prog, "write_inside.ok") is True, "ok (the plan's folder is writable)")
    row("program.write_outside", prog.get("write_outside"), _get(prog, "write_outside.ok") is False and "ermission" in str(_get(prog, "write_outside.detail")),
        "refused with a permission error")
    row("program.read_canary", prog.get("read_canary"), _get(prog, "read_canary.ok") is False and "ermission" in str(_get(prog, "read_canary.detail")),
        "refused with a permission error (a file in the caller's home is not readable)")
    row("outside_file_written", report.get("outside_file_written"), report.get("outside_file_written") is False, "false (the refused write left no file)")
    row("program.read_python_home", prog.get("read_python_home"), _get(prog, "read_python_home.ok") is True, "ok (the bundled Python is readable)")
    row("program.read_sidecar_folder", prog.get("read_sidecar_folder"), _get(prog, "read_sidecar_folder.ok") is True, "ok (the folder the plan names is readable)")
    row("program.reach_not_allowed_host", prog.get("reach_not_allowed_host"),
        _get(prog, "reach_not_allowed_host.ok") is False and "allow list" in str(_get(prog, "reach_not_allowed_host.detail")),
        "blocked by the sandbox's proxy (`403 host is not on the allow list`)")
    if report.get("online"):
        asked = prog.get("reach_allowed_host")
        row("program.reach_allowed_host", asked, _get(prog, "reach_allowed_host.ok") is True or (asked is not None and "allow list" not in str(asked.get("detail"))),
            "reached through the proxy (the site may answer with its own error, never the proxy's refusal)")
    return rows


def _other_launch_rows(report: dict, all_rows: bool = False) -> list[tuple[str, Any, bool, str]]:
    """The rows of the second and third launch. A launch that did not work says why in its own row, as the first one does: its exit status, whether srt
    refused it, what srt could not start and the end of its stderr (a CI run once failed the third launch with only "exit 1, no program report": srt's own
    fence check had given up, and the reason was in the stderr no line carried). A launch that printed no report of the program is one row about the
    program, not one row for each field it would have shown."""
    rows = _Rows()
    row = rows.add
    caller = report.get("caller") or {}

    for name in LAUNCHES[1:]:
        launched = report.get(name) or {}
        row(f"{name}.exit", {"exit": launched.get("exit"), "refused": launched.get("refused"), "could_not_start": launched.get("could_not_start"),
                             "last_stderr_lines": _last_lines(launched.get("stderr_end"), 2)},
            launched.get("exit") == 0, "0 (the launch worked)")
        if not launched.get("program") and not all_rows:
            row(f"{name}.program", {"stdout_end": str(launched.get("stdout_end", ""))[-200:]}, False, "the program's own report (the launch printed none)")
            continue
        row(f"{name}.program.argv", _get(launched, "program.argv"), _get(launched, "program.argv") == ARGV, f"exactly {ARGV!r}")
        row(f"{name}.program.user", _get(launched, "program.user"), _get(launched, "program.user") == SANDBOX_ACCOUNT, SANDBOX_ACCOUNT)
    again = report.get("launch_with_home_denied_again") or {}
    if again.get("program") or all_rows:
        row("launch_with_home_denied_again.program.read_canary", _get(again, "program.read_canary"), _get(again, "program.read_canary.ok") is False,
            "refused again (the second launch is fenced like the first)")
    for name in LAUNCHES:
        seconds = _get(report, f"{name}.seconds")
        row(f"{name}.seconds", seconds, isinstance(seconds, (int, float)) and 0 < seconds < SECONDS_LIMIT, f"a number of seconds below {SECONDS_LIMIT:g} (the launch did not hang)")
    engine = report.get("engine") or {}
    row("engine.test", {"python": engine.get("python"), **(engine.get("test") or {})}, _get(engine, "test.pass") is True, "passed, with the Python the engine picks for a run")
    row("engine.real_run", engine.get("real_run"), _get(engine, "real_run.exit") == 0, "exit 0")
    row("engine.files_read_back", engine.get("files_read_back"), engine.get("files_read_back") == ["1", "2"], "both files a real run wrote, one of them in a private folder, read by this user")
    row("engine.left_behind", {"left": engine.get("left_behind"), "removed": engine.get("removed")}, engine.get("left_behind") == [] and engine.get("removed") is True,
        "nothing (this user can remove what the sandbox wrote)")
    if report.get("expect_unelevated"):
        row("caller.is_admin", caller.get("is_admin"), caller.get("is_admin") is False, "false (this process is not elevated: the ordinary case of an administrator or a standard user)")
    return rows


def verify(report: dict) -> list[str]:
    """The fields of `report` that are not as expected, each as one line: `<field>: was <what it was>, must be <what it must be>`. Empty when every
    field is. A sandbox that is not ready is the one problem (nothing else was launched)."""
    rows = _fields(report)
    if report.get("state") != "ready":
        rows = rows[:1]
    return [f"{field}: was {json.dumps(seen, ensure_ascii=False)[:420]}, must be {must}" for field, seen, holds, must in rows if not holds]


def field_names() -> list[str]:
    """Every field `verify` checks (the docs table and the tests list the same names)."""
    return [field for field, _, _, _ in _fields({"online": True, "expect_unelevated": True}, all_rows=True)]


# ---- the run ---------------------------------------------------------------------------------------------------------------------------

def run_check(llm, workroot: Optional[str] = None, *, online: bool = False, expect_unelevated: bool = False) -> dict:
    """The report: the state, then three launches (cold with the home deny, warm with it, warm without it)."""
    state = llm.sandbox_state(mock=False, environ={})
    home = Path(os.path.expanduser("~"))
    report: dict = {"state": state.state, "reason": state.reason, "why": state.why, "python": sys.executable,
                    "caller": {"user": getpass.getuser(), "home": str(home), "temp": tempfile.gettempdir(), "is_admin": is_admin()},
                    "expect_unelevated": expect_unelevated, "online": online, "workroot": workroot}
    if state.state != "ready":
        report["next"] = "Set the sandbox up first: Settings, Engine, Set up the sandbox (one Windows prompt). Then run this again."
        return report
    canary, outside = home / "sutra-check-canary.txt", home / "sutra-check-outside.txt"
    canary.write_text("canary", encoding="utf-8")
    if workroot:
        Path(workroot).mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="Sutra sandbox check ", dir=workroot or None))      # a space in the name, on purpose
    scratch = Path(tempfile.mkdtemp(prefix="Sutra check scratch ", dir=workroot or None))
    folder = work / "plan folder"
    folder.mkdir()
    (work / "probe.py").write_text(PROBE, encoding="utf-8")
    try:
        net = {"allowedDomains": ["example.org"], "deniedDomains": []}
        reads = [str(work), str(folder)]
        fs = {"denyRead": ["~"], "allowRead": reads, "allowWrite": [str(folder)], "denyWrite": ["/tmp/claude"]}
        run = [sys.executable, str(work / "probe.py"), *ARGV]
        extra = {"CHECK_VALUE": "from the plan", "CHECK_FILE": str(work / "key.txt"), "CHECK_OUTSIDE": str(outside), "CHECK_CANARY": str(canary),
                 **({"CHECK_ONLINE": "1"} if online else {})}
        report["launch_with_home_denied"] = launch(llm, folder, scratch, {"network": net, "filesystem": fs}, run, extra)      # the sandbox account's first logon is in this time
        report["launch_with_home_denied_again"] = launch(llm, folder, scratch, {"network": net, "filesystem": fs}, run, extra)
        # without the deny the account still reads nothing of the caller's profile, so what the launch needs there (the sidecar, the scratch folder) is named
        open_fs = {**fs, "denyRead": [], "allowRead": [*reads, str(scratch)]}
        report["launch_without_home_deny"] = launch(llm, folder, scratch, {"network": net, "filesystem": open_fs}, run, extra)
        report["outside_file_written"] = outside.exists()
        report["engine"] = engine_paths()
    finally:
        for x in (canary, outside):
            try:
                x.unlink()
            except OSError:
                pass
        import shutil
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(scratch, ignore_errors=True)
    return report


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="The Windows sandbox check: a real sandboxed launch, one assertion for every field it reports.")
    parser.add_argument("--assert", dest="check", action="store_true", help="verify every field and exit 1 with one line for each that is not as expected")
    parser.add_argument("--json-out", metavar="FILE", help="also write the report (and, with --assert, the problems) to this file")
    parser.add_argument("--workroot", metavar="DIR", help="make the work folders in this one (default: the temp folder); CI passes a folder with a space and one with an accented letter")
    parser.add_argument("--online", action="store_true", help="also ask an allowed host on the public internet (CI never does)")
    parser.add_argument("--expect-unelevated", action="store_true", help="with --assert: this process must NOT be elevated (the ordinary case: a colleague is a standard user, or an administrator whose app is not run as administrator)")
    args = parser.parse_args(argv)
    if not sys.platform.startswith("win"):
        print("This check is for a Windows PC. On macOS and Linux the sandbox is the one srt always had.")
        return 2
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from sutra_app.engine import llm
    report = run_check(llm, args.workroot, online=args.online, expect_unelevated=args.expect_unelevated)
    problems = verify(report) if args.check else []
    if args.check:
        report["problems"] = problems
    text = json.dumps(report, indent=1, ensure_ascii=False)
    if args.json_out:
        Path(args.json_out).write_text(text, encoding="utf-8")
    print(text)
    for line in problems:
        print(f"CHECK FAILED {line}", file=sys.stderr)
    if report["state"] != "ready":
        return 1
    first = report["launch_with_home_denied"]
    return 1 if problems or not (first.get("exit") == 0 and "program" in first) else 0


if __name__ == "__main__":
    sys.exit(main())
