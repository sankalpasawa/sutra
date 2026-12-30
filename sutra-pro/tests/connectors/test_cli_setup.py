"""cli_setup.py (D685): the guided install of a model CLI, with the network, the installer and the router faked."""
from __future__ import annotations

import os
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from sutra_app.connectors.cli_setup import CliSetup, SetupError
from sutra_app.connectors.models import ConnectorConfig


class FakeHealth:
    def forget_installed(self, name): ...
    def forget_auth(self, name): ...
    def state(self, name): return SimpleNamespace(state="ok", until=None, reason=None)


class FakeConnector:
    def __init__(self, cfg): self.cfg = cfg
    def forget_cli(self): ...
    def begin_sign_in(self): return SimpleNamespace(id="s1", url="https://example.test/device", code="ABCD-1234")
    def sign_in_poll(self, sid): return {"state": "signed_in" if self.router.signed else "pending"}
    def cancel_sign_in(self, sid): ...


class FakeRouter:
    def __init__(self, tmp: Path):
        cfg = ConnectorConfig(data_dir=tmp)
        self.connectors = {"claude": FakeConnector(cfg), "codex": FakeConnector(cfg)}
        for c in self.connectors.values():
            c.router = self
        self.health, self.signed, self.events = FakeHealth(), False, []

    def _emit(self, kind, data): self.events.append((kind, data))

    def provider_summary(self, name, refresh=False):
        exe = getattr(self.connectors[name].cfg, f"{name}_exe")
        return SimpleNamespace(installed=os.path.isfile(exe), signed_in=self.signed, detail="" if self.signed else "not signed in")


def wait(job, state, seconds=5.0):
    end = time.time() + seconds
    while time.time() < end and job.state == "running":
        time.sleep(0.02)
    assert job.state == state, (job.state, job.reason, job.log)


@pytest.fixture
def home(tmp_path):
    (tmp_path / "home").mkdir()
    return tmp_path / "home"


def hold_login(router, argv, job):
    """A fake `claude auth login`: it waits for the browser, like the real one, until the owner is signed in or the job is cancelled."""
    while not router.signed and not job.cancel.is_set():
        time.sleep(0.01)
    return 0


def setup_for(tmp_path, home, *, stream, signed=True, path="/usr/bin:/bin"):
    router = FakeRouter(tmp_path)
    router.signed = signed

    def download(url, dest):
        assert url == "https://claude.ai/install.sh"
        dest.write_text("#!/bin/sh\n")

    return router, CliSetup(router, tmp_path, environ={"PATH": path, "HOME": str(home)}, home=str(home), download=download, stream=stream,
                            poll_s=0.01, sign_in_timeout_s=1.0)


def test_claude_installs_connects_and_verifies(tmp_path, home):
    def stream(argv, env, job, timeout_s, cwd=None):
        assert argv[0] == "bash" and argv[1].endswith("install.sh")
        exe = home / ".local" / "bin" / "claude"
        exe.parent.mkdir(parents=True)
        exe.write_text("#!/bin/sh\n")
        exe.chmod(0o755)
        job.log.append("Installed claude")
        return 0

    router, setup = setup_for(tmp_path, home, stream=stream)
    job = setup.start("claude")
    wait(job, "done")
    states = {s.id: s.state for s in job.steps}
    assert states == {"download": "done", "install": "done", "locate": "done", "sign_in": "skipped", "verify": "done"}
    assert router.connectors["claude"].cfg.claude_exe == str(home / ".local" / "bin" / "claude")
    assert ("connector.health" in [k for k, _ in router.events])
    assert job.as_dict()["log"][-1] == "Installed claude"


def test_a_failing_installer_says_so_in_plain_words_and_the_log_holds_the_rest(tmp_path, home, caplog):
    def stream(argv, env, job, timeout_s, cwd=None):
        job.log.append("curl: (6) Could not resolve host")
        return 6

    _, setup = setup_for(tmp_path, home, stream=stream)
    job = setup.start("claude")
    wait(job, "failed")
    assert job.reason == "The installer of Claude Code stopped before it was done. Check the internet connection, then try again."
    assert "exit code 6" in caplog.text and "Could not resolve host" in caplog.text
    assert job.step("install").state == "failed" and job.step("locate").state == "pending"


def test_a_download_error_is_shown_not_raised(tmp_path, home):
    router = FakeRouter(tmp_path)

    def bad(url, dest):
        raise SetupError("Could not download it: offline. Check the internet connection and try again.")

    setup = CliSetup(router, tmp_path, environ={"PATH": "/bin", "HOME": str(home)}, home=str(home), download=bad, stream=lambda *a, **k: 0)
    job = setup.start("claude")
    wait(job, "failed")
    assert job.step("download").state == "failed" and "offline" in job.reason


def test_codex_without_npm_is_refused_before_anything_runs(tmp_path, home):
    _, setup = setup_for(tmp_path, home, stream=lambda *a, **k: 0, path="/nonexistent")
    setup._which = lambda name: None
    with pytest.raises(SetupError, match="npm"):
        setup.start("codex")
    assert setup.status()["providers"]["codex"]["can_install"] is False


def test_codex_installs_into_sutras_own_folder_and_shows_the_sign_in_code(tmp_path, home):
    seen = {}

    def stream(argv, env, job, timeout_s, cwd=None):
        seen["argv"] = argv
        exe = Path(argv[argv.index("--prefix") + 1]) / "bin" / "codex"
        exe.parent.mkdir(parents=True)
        exe.write_text("#!/bin/sh\n")
        exe.chmod(0o755)
        return 0

    router, setup = setup_for(tmp_path, home, stream=stream, signed=False)
    setup._which = lambda name: "/usr/bin/npm" if name == "npm" else None
    job = setup.start("codex")
    end = time.time() + 5
    while time.time() < end and job.step("sign_in").state != "waiting":
        time.sleep(0.02)
    assert job.step("sign_in").extra == {"url": "https://example.test/device", "code": "ABCD-1234"}
    assert seen["argv"][1:4] == ["install", "-g", "--prefix"] and seen["argv"][-1] == "@openai/codex"
    router.signed = True
    wait(job, "done")
    assert job.step("download").state == "skipped"
    assert router.connectors["codex"].cfg.codex_exe == str(tmp_path / "cli" / "codex" / "bin" / "codex")


def test_a_cancel_stops_a_waiting_sign_in(tmp_path, home):
    def stream(argv, env, job, timeout_s, cwd=None):
        if argv[1:3] == ["auth", "login"]:
            return hold_login(router, argv, job)
        exe = home / ".local" / "bin" / "claude"
        exe.parent.mkdir(parents=True, exist_ok=True)
        exe.write_text("#!/bin/sh\n")
        exe.chmod(0o755)
        return 0

    router, setup = setup_for(tmp_path, home, stream=stream, signed=False)
    setup.sign_in_timeout_s = 30
    job = setup.start("claude")
    end = time.time() + 5
    while time.time() < end and job.step("sign_in").state != "waiting":
        time.sleep(0.02)
    assert setup.cancel(job.id) is True
    wait(job, "cancelled")
    assert setup.cancel("nope") is False


def test_only_one_job_per_provider_runs_at_once(tmp_path, home):
    release = []

    def stream(argv, env, job, timeout_s, cwd=None):
        while not release and not job.cancel.is_set():
            time.sleep(0.01)
        return 1

    _, setup = setup_for(tmp_path, home, stream=stream)
    job = setup.start("claude")
    time.sleep(0.1)
    with pytest.raises(SetupError, match="already"):
        setup.start("claude")
    release.append(1)
    wait(job, "failed")


def test_status_reports_ready_only_when_installed_and_signed_in(tmp_path, home):
    router, setup = setup_for(tmp_path, home, stream=lambda *a, **k: 0, signed=True)
    assert setup.status()["ready"] is False
    exe = Path(router.connectors["claude"].cfg.claude_exe)
    router.connectors["claude"].cfg = router.connectors["claude"].cfg.model_copy(update={"claude_exe": str(tmp_path / "claude")})
    (tmp_path / "claude").write_text("x")
    body = setup.status()
    assert body["ready"] is True and body["ready_providers"] == ["claude"]
    assert exe is not None


def test_an_installed_but_signed_out_cli_skips_download_and_install(tmp_path, home):
    ran = []
    def stream(argv, env, job, timeout_s, cwd=None):
        ran.append(argv)
        return hold_login(router, argv, job)

    router, setup = setup_for(tmp_path, home, stream=stream, signed=False)
    exe = home / ".local" / "bin" / "claude"
    exe.parent.mkdir(parents=True)
    exe.write_text("x")
    exe.chmod(0o755)
    router.connectors["claude"].cfg = router.connectors["claude"].cfg.model_copy(update={"claude_exe": str(exe)})
    job = setup.start("claude")
    end = time.time() + 5
    while time.time() < end and job.step("sign_in").state != "waiting":
        time.sleep(0.02)
    assert job.step("download").state == "skipped" and job.step("install").state == "skipped"
    assert [a[1:] for a in ran] == [["auth", "login"]]
    router.signed = True
    wait(job, "done")


def test_a_login_that_exits_before_the_owner_signs_in_fails_the_job(tmp_path, home):
    def stream(argv, env, job, timeout_s, cwd=None):
        if argv[1:3] == ["auth", "login"]:
            job.log.append("Error: unknown command")
            return 1
        exe = home / ".local" / "bin" / "claude"
        exe.parent.mkdir(parents=True, exist_ok=True)
        exe.write_text("#!/bin/sh\n")
        exe.chmod(0o755)
        return 0

    _, setup = setup_for(tmp_path, home, stream=stream, signed=False)
    job = setup.start("claude")
    wait(job, "failed")
    assert "closed before you finished" in job.reason and job.step("sign_in").state == "failed"


def test_the_sign_in_link_is_the_logins_own_not_the_installers(tmp_path, home):
    def stream(argv, env, job, timeout_s, cwd=None):
        if argv[1:3] == ["auth", "login"]:
            job.log.append("Open https://claude.ai/oauth/authorize?x=1 to sign in")
            return hold_login(router, argv, job)
        exe = home / ".local" / "bin" / "claude"
        exe.parent.mkdir(parents=True, exist_ok=True)
        exe.write_text("#!/bin/sh\n")
        exe.chmod(0o755)
        job.log.append("fetching https://downloads.claude.ai/x")
        return 0

    router, setup = setup_for(tmp_path, home, stream=stream, signed=False)
    job = setup.start("claude")
    end = time.time() + 5
    while time.time() < end and "url" not in job.step("sign_in").extra:
        time.sleep(0.02)
    assert job.step("sign_in").extra == {"url": "https://claude.ai/oauth/authorize?x=1"}
    router.signed = True
    wait(job, "done")


def test_an_unexpected_error_marks_the_step_failed(tmp_path, home, caplog):
    def stream(argv, env, job, timeout_s, cwd=None):
        raise RuntimeError("boom")

    _, setup = setup_for(tmp_path, home, stream=stream)
    job = setup.start("claude")
    wait(job, "failed")
    assert job.step("install").state == "failed" and job.reason == "Something went wrong while it was set up. Try again." and "boom" in caplog.text


def test_a_download_without_a_network_says_what_to_do_and_no_words_of_a_program(tmp_path, monkeypatch, caplog):
    import urllib.request
    from sutra_app.connectors.cli_setup import _download

    class Offline:
        def open(self, req, timeout):
            raise urllib.request.URLError(OSError(11001, "getaddrinfo failed"))

    monkeypatch.setattr(urllib.request, "build_opener", lambda *a: Offline())
    with pytest.raises(SetupError) as caught:
        _download("https://claude.ai/install.sh", tmp_path / "install.sh")
    assert str(caught.value) == "It could not be downloaded. Check the internet connection, then try again."
    assert "getaddrinfo failed" in caplog.text


def test_the_download_refuses_a_redirect_to_http_and_a_page_that_is_not_a_script(tmp_path):
    import urllib.request
    from sutra_app.connectors.cli_setup import _download, _HttpsOnly

    with pytest.raises(SetupError, match="not https"):
        _download("http://claude.ai/install.sh", tmp_path / "x")
    with pytest.raises(SetupError, match="not https"):
        _HttpsOnly().redirect_request(urllib.request.Request("https://a.test/"), None, 302, "Found", {}, "http://evil.test/x")
    assert _HttpsOnly().redirect_request(urllib.request.Request("https://a.test/"), None, 302, "Found", {}, "https://b.test/x") is not None


# ---- Windows (D711, first numbered D686): the same guided install, PowerShell for Claude Code, the file stored because Windows has no folder discovery ----------------------

@pytest.fixture
def on_windows(monkeypatch):
    """Windows as far as this module can tell (`oslayer.IS_WINDOWS`); the fakes stand in for PowerShell and the installer."""
    from sutra_app import oslayer
    monkeypatch.setattr(oslayer, "IS_WINDOWS", True)


def windows_setup(tmp_path, home, *, stream, signed=True, powershell=True, download=None):
    router = FakeRouter(tmp_path)
    router.signed = signed
    tools = tmp_path / "tools"
    tools.mkdir()
    if powershell:
        shell = tools / "powershell"
        shell.write_text("#!/bin/sh\n")
        shell.chmod(0o755)
    seen = {}

    def fetch(url, dest):
        seen["url"], seen["dest"] = url, dest
        dest.write_text("# fetches https://downloads.claude.ai/claude-code-releases\n")

    environ = {"PATH": str(tools), "SystemRoot": "C:\\Windows", "USERPROFILE": str(home), "LOCALAPPDATA": "C:\\x", "ANTHROPIC_API_KEY": "sk-secret"}
    setup = CliSetup(router, tmp_path, environ=environ, home=str(home), download=download or fetch, stream=stream, poll_s=0.01, sign_in_timeout_s=1.0)
    return router, setup, seen, tools


def test_on_windows_claude_installs_with_powershell_and_the_file_is_stored(tmp_path, home, on_windows):
    ran = {}

    def stream(argv, env, job, timeout_s, cwd=None):
        ran["argv"], ran["env"] = argv, env
        exe = home / ".local" / "bin" / "claude.exe"
        exe.parent.mkdir(parents=True)
        exe.write_text("MZ")
        exe.chmod(0o755)
        return 0

    router, setup, seen, tools = windows_setup(tmp_path, home, stream=stream)
    assert setup.status()["providers"]["claude"]["can_install"] is True
    job = setup.start("claude")
    wait(job, "done")
    assert seen["url"] == "https://claude.ai/install.ps1" and seen["dest"].name == "install.ps1"
    argv = ran["argv"]
    assert argv[0] == str(tools / "powershell") and argv[1:6] == ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]
    assert argv[6].endswith("install.ps1")
    assert ran["env"]["SYSTEMROOT"] == "C:\\Windows" and ran["env"]["USERPROFILE"] == str(home)
    assert "ANTHROPIC_API_KEY" not in ran["env"]                                      # a Windows installer gets the profile and temp variables, never a key
    claude_exe = str(home / ".local" / "bin" / "claude.exe")
    assert router.connectors["claude"].cfg.claude_exe == claude_exe
    assert (tmp_path / "connectors" / "bins.json").read_text().count("claude.exe") == 1     # stored, so the next start finds it without PATH


def test_on_windows_without_powershell_claude_cannot_be_started(tmp_path, home, on_windows):
    _, setup, _, _ = windows_setup(tmp_path, home, stream=lambda *a, **k: 0, powershell=False)
    assert setup.status()["providers"]["claude"]["can_install"] is False
    with pytest.raises(SetupError, match="not available"):
        setup.start("claude")


def test_on_windows_codex_is_the_cmd_file_in_sutras_own_folder(tmp_path, home, on_windows):
    def stream(argv, env, job, timeout_s, cwd=None):
        shim = Path(argv[argv.index("--prefix") + 1]) / "codex.cmd"                    # npm on Windows puts the shim in the prefix, not in bin/
        shim.parent.mkdir(parents=True, exist_ok=True)
        shim.write_text("@echo off\n")
        shim.chmod(0o755)
        return 0

    router, setup, _, tools = windows_setup(tmp_path, home, stream=stream)
    (tools / "npm").write_text("#!/bin/sh\n")
    (tools / "npm").chmod(0o755)
    job = setup.start("codex")
    wait(job, "done")
    assert router.connectors["codex"].cfg.codex_exe == str(tmp_path / "cli" / "codex" / "codex.cmd")


def test_the_powershell_download_must_be_the_vendors_text_not_a_page(tmp_path, monkeypatch):
    import urllib.request
    from sutra_app.connectors import cli_setup

    class Opener:
        def __init__(self, body): self.body = body
        def open(self, req, timeout=None): return self
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self, n): return self.body

    def serve(body):
        monkeypatch.setattr(urllib.request, "build_opener", lambda *h: Opener(body))

    serve(b"param([string]$Target)\n$DOWNLOAD_BASE_URL = 'https://downloads.claude.ai/claude-code-releases'\n")
    cli_setup._download("https://claude.ai/install.ps1", tmp_path / "ok.ps1")
    assert (tmp_path / "ok.ps1").exists()
    for body in (b"<!doctype html><html>downloads.claude.ai</html>", b"Write-Host 'hello'\n", b"\x00\x01"):
        serve(body)
        with pytest.raises(SetupError, match="not an installer script"):
            cli_setup._download("https://claude.ai/install.ps1", tmp_path / "bad.ps1")
    serve(b"Write-Host hi\n")                                                          # the same text is no shell script either
    with pytest.raises(SetupError, match="not an installer script"):
        cli_setup._download("https://claude.ai/install.sh", tmp_path / "bad.sh")
