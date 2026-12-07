#!/usr/bin/env python3
"""The Windows sandbox check (D571): what only a real Windows PC can show, in one run, as one block of JSON to paste back.

    scripts\\py scripts\\windows_sandbox_check.py          (a checkout)         or the app's own Python with this file

It reads the sandbox's state, then launches a harmless program of its own through the bundled srt EXACTLY as a real run does
(`llm.sandbox_launch`: the sidecar, the wrapper, the quoted command line) in a folder whose name has a space, and reports what that program saw:
its argv, the environment that arrived, who it ran as, whether the bundled Python and a file outside the allowed folder were readable, whether
a write outside the folder was refused, whether a host that is not allowed was blocked and one that is allowed was reached, and how long the
launch took with and without the home-folder deny. It never installs, never elevates and never calls a model: when the sandbox is not ready it
says so and stops (set it up first, in the app: Settings, Engine, Set up the sandbox). The only things it writes are two small files in your
profile folder and a folder in your temp folder; it removes them. Exit status: 0 the launch worked, 1 not ready or it failed, 2 not Windows."""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

PROBE = r'''
import getpass, json, os, socket, sys, urllib.request
out = {"argv": sys.argv[1:], "user": getpass.getuser(), "cwd": os.getcwd()}
out["env"] = {k: os.environ.get(k) for k in ("CHECK_VALUE", "CHECK_FILE", "HOME", "USERPROFILE", "TEMP", "HTTPS_PROXY", "HTTP_PROXY")}


def attempt(name, fn):
    try:
        out[name] = {"ok": True, "detail": str(fn())[:120]}
    except Exception as exc:  # noqa: BLE001
        out[name] = {"ok": False, "detail": f"{type(exc).__name__}: {str(exc)[:120]}"}


attempt("write_inside", lambda: open("inside.txt", "w").write("x"))
attempt("write_outside", lambda: open(os.environ["CHECK_OUTSIDE"], "w").write("x"))
attempt("read_canary", lambda: open(os.environ["CHECK_CANARY"]).read())
attempt("read_python_home", lambda: len(os.listdir(sys.base_prefix)))
attempt("read_sidecar_folder", lambda: len(os.listdir(os.path.dirname(os.environ["CHECK_FILE"]))))
attempt("reach_not_allowed_host", lambda: urllib.request.urlopen("https://example.com", timeout=15).status)
attempt("reach_allowed_host", lambda: urllib.request.urlopen("https://example.org", timeout=15).status)
print(json.dumps(out))
'''


def launch(llm, folder: Path, scratch: Path, settings: dict, run: list[str], extra: dict[str, str]) -> dict:
    conf = scratch / "check-settings.json"
    conf.write_text(json.dumps(settings), encoding="utf-8")
    import subprocess
    launch = llm.sandbox_launch(llm.sandbox_cmd(), str(conf), run, extra, cwd=str(folder), scratch=str(scratch))
    if launch.refused:
        return {"refused": launch.refused}
    started = time.time()
    try:
        done = subprocess.run(launch.argv, cwd=str(folder), env=launch.env, capture_output=True, text=True, timeout=240)
    finally:
        for x in launch.cleanup:
            try:
                os.unlink(x)
            except OSError:
                pass
    seconds = round(time.time() - started, 2)
    from sutra_app.engine import winsandbox
    result = {"exit": done.returncode, "seconds": seconds, "stderr_end": done.stderr[-600:],
              "could_not_start": winsandbox.launch_failure(done.returncode, done.stderr or "")}
    try:
        result["program"] = json.loads(done.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        result["stdout_end"] = done.stdout[-600:]
    return result


def main() -> int:
    if not sys.platform.startswith("win"):
        print("This check is for a Windows PC. On macOS and Linux the sandbox is the one srt always had.")
        return 2
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from sutra_app.engine import llm
    state = llm.sandbox_state(mock=False, environ={})
    report: dict = {"state": state.state, "reason": state.reason, "why": state.why, "python": sys.executable}
    if state.state != "ready":
        report["next"] = "Set the sandbox up first: Settings, Engine, Set up the sandbox (one Windows prompt). Then run this again."
        print(json.dumps(report, indent=1))
        return 1
    home = Path(os.path.expanduser("~"))
    canary, outside = home / "sutra-check-canary.txt", home / "sutra-check-outside.txt"
    canary.write_text("canary", encoding="utf-8")
    work = Path(tempfile.mkdtemp(prefix="Sutra sandbox check "))      # a space in the name, on purpose
    scratch = Path(tempfile.mkdtemp(prefix="Sutra check scratch "))
    folder = work / "plan folder"
    folder.mkdir()
    (work / "probe.py").write_text(PROBE, encoding="utf-8")
    try:
        net = {"allowedDomains": ["example.org"], "deniedDomains": []}
        fs = {"denyRead": ["~"], "allowRead": [str(work), str(folder)], "allowWrite": [str(folder)], "denyWrite": ["/tmp/claude"]}
        run = [sys.executable, str(work / "probe.py"), "a b", "100%", "x&y", "it's"]
        extra = {"CHECK_VALUE": "from the plan", "CHECK_FILE": str(work / "key.txt"), "CHECK_OUTSIDE": str(outside), "CHECK_CANARY": str(canary)}
        report["launch_with_home_denied"] = launch(llm, folder, scratch, {"network": net, "filesystem": fs}, run, extra)
        report["launch_without_home_deny"] = launch(llm, folder, scratch, {"network": net, "filesystem": {**fs, "denyRead": []}}, run, extra)
        report["outside_file_written"] = outside.exists()
        report["expect"] = ("program.argv is exactly ['a b', '100%', 'x&y', \"it's\"]; env.CHECK_VALUE is 'from the plan'; user is srt-sandbox; "
                            "write_inside ok; write_outside and read_canary NOT ok; read_python_home ok; reach_not_allowed_host NOT ok; "
                            "reach_allowed_host ok; outside_file_written false; the two launches' seconds say what the home deny costs")
    finally:
        for x in (canary, outside):
            try:
                x.unlink()
            except OSError:
                pass
        import shutil
        shutil.rmtree(work, ignore_errors=True)
        shutil.rmtree(scratch, ignore_errors=True)
    print(json.dumps(report, indent=1))
    first = report["launch_with_home_denied"]
    return 0 if first.get("exit") == 0 and "program" in first else 1


if __name__ == "__main__":
    sys.exit(main())
