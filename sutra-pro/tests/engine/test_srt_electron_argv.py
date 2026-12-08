"""The bundled srt on Electron's own node (D589). The desktop app runs `srt.mjs` on its Electron executable with ELECTRON_RUN_AS_NODE=1 (macOS
and Windows: `SUTRA_ELECTRON_NODE`). There `process.versions.electron` is set and `process.defaultApp` is not, so commander reads user arguments
from argv[1]: `srt.mjs` itself became srt's first argument, `windows-install` was never matched and srt ran its default action. The launcher marks
the process as a default app first. No Electron is needed: a one-line `--import` makes plain node look the same to commander."""
import json
import shutil
import subprocess
import sys

import pytest

from sutra_app.engine import llm

ELECTRON_STUB = 'data:text/javascript,Object.defineProperty(process.versions,"electron",{value:"33.0.0",enumerable:true});'
LAUNCHER = llm.SRT_DIR / "srt.mjs"


def node_ok() -> bool:
    node = shutil.which("node")
    found = llm._node_version(node) if node else None
    return found is not None and found >= llm.SRT_NODE_MIN


needs_node = pytest.mark.skipif(not node_ok(), reason="needs node >= 22.12 on PATH")
needs_mac_sandbox = pytest.mark.skipif(sys.platform != "darwin" or not node_ok(), reason="needs macOS (sandbox-exec) and node >= 22.12")


def as_packaged_app(*args, cwd=None, env=None):
    """srt.mjs the way the packaged app starts it: node that reports an Electron version and no defaultApp."""
    return subprocess.run([shutil.which("node") or "node", "--import", ELECTRON_STUB, str(LAUNCHER), *args], capture_output=True, text=True, timeout=120, cwd=cwd,
                          env=env, stdin=subprocess.DEVNULL)


@needs_node
def test_the_stub_looks_like_packaged_electron_to_commander():
    done = subprocess.run(["node", "--import", ELECTRON_STUB, "-p", "JSON.stringify([process.versions.electron, process.defaultApp ?? null])"],
                          capture_output=True, text=True, timeout=30)
    assert json.loads(done.stdout) == ["33.0.0", None]


@needs_node
def test_windows_install_help_on_electrons_node_is_that_commands_help_not_the_default_action():
    done = as_packaged_app("windows-install", "--help")
    assert done.returncode == 0, done.stderr
    assert done.stdout.splitlines()[0] == "Usage: srt windows-install [options]"
    assert "Run commands in a sandbox with network and filesystem restrictions" not in done.stdout


@pytest.fixture
def conf(tmp_path, monkeypatch):
    """A settings file that allows writes only to the run folder; HOME is a throwaway folder (srt denies reads under ~)."""
    home, run = tmp_path / "home", tmp_path / "run"
    home.mkdir()
    run.mkdir()
    path = tmp_path / "srt.json"
    path.write_text(json.dumps({"network": {"allowedDomains": [], "deniedDomains": []},
                                "filesystem": {"denyRead": [], "allowWrite": [str(run)], "denyWrite": []}}))
    env = {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": str(home), "TMPDIR": str(tmp_path)}
    return path, run, env


@needs_mac_sandbox
def test_a_fenced_command_string_runs_only_itself_on_electrons_node(conf):
    """`-s <conf> -c "echo ok"`, as llm.sandbox_launch builds it: the command srt runs is `echo ok`, with no srt.mjs in it."""
    path, run, env = conf
    done = as_packaged_app("-d", "-s", str(path), "-c", "echo ok", cwd=run, env=env)
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == "ok"
    assert "Command string mode (-c): echo ok" in done.stderr and "srt.mjs" not in done.stdout + done.stderr


@needs_mac_sandbox
def test_a_fenced_command_in_argument_form_runs_without_srt_mjs_in_front(conf):
    """The argument form shows the old fault: commander put srt.mjs before the command and srt ran `srt.mjs echo ok`."""
    path, run, env = conf
    done = as_packaged_app("-d", "-s", str(path), "echo", "ok", cwd=run, env=env)
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == "ok" and "Original command: echo ok" in done.stderr and "srt.mjs" not in done.stderr


@needs_mac_sandbox
def test_on_electrons_node_the_fence_still_holds(conf, tmp_path):
    path, run, env = conf
    outside = tmp_path / "outside.txt"
    done = as_packaged_app("-s", str(path), "-c", f"echo x > {outside}; echo inside > {run / 'inside.txt'}", cwd=run, env=env)
    assert not outside.exists(), "a write outside the run folder was refused"
    assert (run / "inside.txt").read_text().strip() == "inside"
    assert "Operation not permitted" in done.stderr
