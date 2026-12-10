"""The conditions of a builder's shell, one at a time (D612). `decide` is pure, so each condition is a row: everything else offering, one thing wrong, and the reason named.

Also the host-facing parts: the switch words, the program check (the bytes of the `claude` file), the backend probes, the router's use of the verdict, and the rule that an ordinary run is not touched.
"""
from __future__ import annotations

import logging
import os
import sys

import pytest

from sutra_app.connectors import shell_gate
from sutra_app.connectors.node_tools import NARROWEST, NodeRights
from sutra_app.connectors.router import Router
from sutra_app.connectors.shell_gate import ShellFacts, ShellVerdict, backend_starts, decide, facts_from_host, folder_is_plain, program_knows, switch_is_off
from sutra_app.connectors.shell_settings import CLI_KEYS
from sutra_app.engine.port import CallTag, ToolGrant

TAG = CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="worker")
GOOD = ShellFacts(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False, peers_hidden=True)


@pytest.fixture
def grant(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    return ToolGrant(tools=("Read", "Write", "Edit", "Glob", "Grep", "Bash"), allow=("Read", "Bash"), cwd=os.path.realpath(root / "out"), root=os.path.realpath(root), usd=1, log_chars=5,
                     sandbox=True, sandbox_ready=True)


def test_everything_in_order_offers_the_shell(grant):
    assert decide(grant, TAG, GOOD) == ShellVerdict(True, "offered")
    assert decide(grant, TAG, ShellFacts("linux", False, None, True, True, False, True)).offered


def test_a_default_facts_object_is_the_closed_one(grant):
    assert decide(grant, TAG, ShellFacts()).offered is False


@pytest.mark.parametrize("name, facts, tag, grant_update, reason", [
    ("kill switch", ShellFacts("darwin", True, None, True, True, False, True), TAG, {}, "kill_switch"),
    ("a judge", GOOD, CallTag(function="judge", role="judge", node_role="worker"), {}, "not_a_builder"),
    ("no role", GOOD, CallTag(function="audit"), {}, "not_a_builder"),
    ("a reviewer node", GOOD, CallTag(function="W-1", role="builder", node_id="nd_0123456789ab", node_role="reviewer"), {}, "not_a_builder"),
    ("a planner node", GOOD, CallTag(function="W-1", role="builder", node_role="planner"), {}, "not_a_builder"),
    ("windows", ShellFacts("win32", False, None, True, True, False, True), TAG, {}, "windows"),
    ("an odd platform", ShellFacts("freebsd14", False, None, True, True, False, True), TAG, {}, "platform"),
    ("the owner's bypass", ShellFacts("darwin", False, "0", True, True, False, True), TAG, {}, "sandbox_bypassed"),
    ("the engine's sandbox off", GOOD, TAG, {"sandbox": False, "sandbox_ready": False}, "sandbox_off"),
    ("on but not ready (broken)", GOOD, TAG, {"sandbox_ready": False}, "sandbox_not_ready"),
    ("backend missing", ShellFacts("darwin", False, None, False, True, False, True), TAG, {}, "backend_missing"),
    ("program unverified", ShellFacts("darwin", False, None, True, False, False, True), TAG, {}, "program_unverified"),
    ("managed policy", ShellFacts("darwin", False, None, True, True, True, True), TAG, {}, "managed_policy"),
    ("other programs' environment is readable", ShellFacts("darwin", False, None, True, True, False, False), TAG, {}, "process_env_readable"),
])
def test_one_failing_condition_names_its_reason(grant, name, facts, tag, grant_update, reason):
    verdict = decide(grant.model_copy(update=grant_update), tag, facts)
    assert (verdict.offered, verdict.reason) == (False, reason), name


def test_the_first_failure_names_the_reason_when_several_fail(grant):
    assert decide(grant, TAG, ShellFacts("win32", True, "0", False, False, True, True)).reason == "kill_switch"
    assert decide(grant, TAG, ShellFacts("win32", False, "0", False, False, True, True)).reason == "windows"
    assert decide(grant.model_copy(update={"sandbox": False}), TAG, ShellFacts("darwin", False, "0", False, False, True, True)).reason == "sandbox_bypassed"
    assert decide(grant, TAG, ShellFacts("darwin", False, None, False, False, True, True)).reason == "backend_missing"
    assert decide(grant, TAG, ShellFacts("darwin", False, None, True, False, True, True)).reason == "program_unverified"
    assert decide(grant, TAG, ShellFacts("darwin", False, None, False, False, True, False)).reason == "backend_missing"
    assert decide(grant, TAG, ShellFacts("darwin", False, None, True, False, True, False)).reason == "process_env_readable"


def test_every_reason_the_gate_can_give_is_a_declared_one(grant):
    seen = {decide(grant, TAG, GOOD).reason}
    seen |= {decide(grant, TAG, f).reason for f in (ShellFacts(), ShellFacts("win32", False), ShellFacts("x", False))}
    assert seen <= set(shell_gate.REASONS)


@pytest.mark.parametrize("name", ["a*b", "a?b", "a[b", "a]b", "a{b", "a}b", "a\\b", "a\x07b", "a\nb"])
def test_a_folder_with_a_wild_card_or_control_character_gets_no_shell(tmp_path, name):
    root = tmp_path / "run"
    folder = root / name
    folder.mkdir(parents=True)
    grant = ToolGrant(tools=("Bash",), allow=("Bash",), cwd=str(folder), root=str(root), usd=1, log_chars=5, sandbox=True, sandbox_ready=True)
    assert decide(grant, TAG, GOOD) == ShellVerdict(False, "folder_not_plain")


def test_the_folder_must_be_strictly_inside_the_run_folder(tmp_path):
    root = tmp_path / "run"
    (root / "out").mkdir(parents=True)
    (tmp_path / "run-other").mkdir()
    assert folder_is_plain(str(root / "out"), str(root)) is True
    assert folder_is_plain(str(root), str(root)) is False
    assert folder_is_plain(str(tmp_path / "run-other"), str(root)) is False
    assert folder_is_plain(str(tmp_path), str(root)) is False
    assert folder_is_plain("", str(root)) is False and folder_is_plain(str(root / "out"), "") is False
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (root / "link").symlink_to(elsewhere)
    assert folder_is_plain(str(root / "link"), str(root)) is False                # real paths are compared


def test_decide_reads_nothing_from_the_host(monkeypatch):
    monkeypatch.setattr(shell_gate.shutil, "which", lambda *a: pytest.fail("decide looks at the host"))
    monkeypatch.setattr(shell_gate.subprocess, "run", lambda *a, **k: pytest.fail("decide starts a program"))
    grant = ToolGrant(tools=("Bash",), allow=("Bash",), cwd="/nonexistent-aaa/run/out", root="/nonexistent-aaa/run", usd=1, log_chars=5, sandbox=True, sandbox_ready=True)
    assert decide(grant, TAG, GOOD).offered is True


# ---- the switch -----------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("raw, off", [
    (None, False), ("", False), ("  ", False),                                         # unset: the default is on
    ("1", False), ("true", False), ("YES", False), (" on ", False),                    # the explicit on words
    ("0", True), ("false", True), ("no", True), ("off", True),
    ("disabled", True), ("none", True), ("n", True), ("-1", True), ("2", True), ("onn", True), ("enable", True), ("maybe", True),       # anything else is off
])
def test_the_switch_is_on_only_for_unset_or_an_explicit_on_word(raw, off):
    assert switch_is_off(raw) is off


def test_a_switch_that_is_off_starts_nothing_and_says_so_in_the_log(caplog):
    shell_gate._WARNED.clear()
    ran = []
    with caplog.at_level(logging.WARNING, logger="sutra_app.connectors.shell_gate"):
        facts = facts_from_host(exe="/nonexistent", keys=CLI_KEYS, environ={"SUTRA_BUILDER_SHELL": "disabled"}, platform="darwin", run=lambda argv: ran.append(argv) or 0)
    assert facts.killed is True and ran == [] and "SUTRA_BUILDER_SHELL" in caplog.text


def test_a_switch_that_is_off_is_reported_once_per_value_not_on_every_call(caplog):
    """The gate is asked for every call of a step: a warning per call fills the log, and the one line is enough to read why there is no shell (round 4, gate finding 7)."""
    shell_gate._WARNED.clear()
    with caplog.at_level(logging.DEBUG, logger="sutra_app.connectors.shell_gate"):
        for _ in range(3):
            facts_from_host(exe="/nonexistent", keys=CLI_KEYS, environ={"SUTRA_BUILDER_SHELL": "disabled"}, platform="darwin", run=lambda argv: 0)
        warned = [r for r in caplog.records if r.levelno == logging.WARNING and "SUTRA_BUILDER_SHELL" in r.getMessage()]
        assert len(warned) == 1
        facts_from_host(exe="/nonexistent", keys=CLI_KEYS, environ={"SUTRA_BUILDER_SHELL": "0"}, platform="darwin", run=lambda argv: 0)
        assert len([r for r in caplog.records if r.levelno == logging.WARNING and "SUTRA_BUILDER_SHELL" in r.getMessage()]) == 2      # another value is reported again


def test_the_switch_does_not_touch_the_engines_own_sandbox_state():
    """(f) The shell's switch is its own variable: the real run's and the test rerun's sandbox (`J2_SANDBOX`, read by `llm.sandbox_state`) is the same with it off, on or garbled."""
    from sutra_app.engine import llm
    for value in (None, "0", "off", "disabled", "1", "garbage"):
        env = {"J2_SANDBOX": "1", **({"SUTRA_BUILDER_SHELL": value} if value is not None else {})}
        state = llm.sandbox_state(mock=False, environ=env)
        assert (state.state, state.on) == ("ready", True)


# ---- the host facts -------------------------------------------------------------------------------------------------------------------

def test_program_knows_needs_every_key_in_the_programs_own_bytes(tmp_path):
    exe = tmp_path / "claude"
    exe.write_bytes(b"\x00junk" + b"\x00".join(k.encode() for k in CLI_KEYS) + b"\x00more")
    shell_gate._KNOWS.clear()
    assert program_knows(str(exe), CLI_KEYS) is True
    for missing in CLI_KEYS:
        old = tmp_path / f"claude-without-{missing}"
        old.write_bytes(b"\x00".join(k.encode() for k in CLI_KEYS if k != missing))
        assert program_knows(str(old), CLI_KEYS) is False, missing
    assert program_knows(str(tmp_path / "nope"), CLI_KEYS) is False and program_knows(str(exe), ()) is False and program_knows("", CLI_KEYS) is False


def test_program_knows_finds_a_key_that_straddles_two_reads(tmp_path, monkeypatch):
    monkeypatch.setattr(shell_gate, "_CHUNK", 16)
    exe = tmp_path / "claude"
    exe.write_bytes(b"x" * 11 + b"failIfUnavailable" + b"y" * 7)
    shell_gate._KNOWS.clear()
    assert program_knows(str(exe), ("failIfUnavailable",)) is True


def test_program_knows_is_remembered_per_file_and_forgets_a_changed_one(tmp_path):
    exe = tmp_path / "claude"
    exe.write_bytes(b"failIfUnavailable")
    shell_gate._KNOWS.clear()
    assert program_knows(str(exe), ("failIfUnavailable",)) is True
    exe.write_bytes(b"something else entirely")                                         # another size: another entry
    assert program_knows(str(exe), ("failIfUnavailable",)) is False


def test_the_installed_claude_program_is_not_trusted_unless_it_knows_the_keys(tmp_path):
    """A shell script that stands in for the program (a shim) holds none of the keys: no shell."""
    shim = tmp_path / "claude"
    shim.write_text("#!/bin/sh\nexec /somewhere/else/claude \"$@\"\n")
    shell_gate._KNOWS.clear()
    assert program_knows(str(shim), CLI_KEYS) is False


def test_backend_probes_on_a_mac_need_the_program_to_run():
    seen = []
    assert backend_starts("darwin", run=lambda argv: seen.append(argv) or 0) is (os.path.exists("/usr/bin/sandbox-exec"))
    assert backend_starts("darwin", run=lambda argv: 1) is False                         # present but it cannot apply a profile (an app that is itself sandboxed)
    assert backend_starts("darwin", run=lambda argv: -1) is False


def test_backend_probes_on_linux_need_bwrap_to_start_and_socat_to_exist():
    have = {"bwrap": "/usr/bin/bwrap", "socat": "/usr/bin/socat"}
    runs = []
    assert backend_starts("linux", run=lambda argv: runs.append(argv) or 0, which=have.get) is True
    assert runs[0][0] == "/usr/bin/bwrap" and "--unshare-net" in runs[0] and "--unshare-user" in runs[0] and "--unshare-pid" in runs[0]
    assert backend_starts("linux", run=lambda argv: 1, which=have.get) is False          # user namespaces switched off
    assert backend_starts("linux", run=lambda argv: 0, which={"bwrap": "/usr/bin/bwrap"}.get) is False
    assert backend_starts("linux", run=lambda argv: 0, which={"socat": "/usr/bin/socat"}.get) is False
    assert backend_starts("linux", run=lambda argv: pytest.fail("starts nothing"), which=lambda n: None) is False


def test_backend_probes_for_any_other_platform_are_closed():
    for plat in ("win32", "freebsd14", ""):
        assert backend_starts(plat, run=lambda argv: pytest.fail("starts nothing")) is False


def test_facts_from_host_reads_the_managed_policy_places(monkeypatch):
    kw = dict(exe="", keys=(), run=lambda argv: 0, which=lambda n: "/x/" + n)
    monkeypatch.setattr(shell_gate.os.path, "exists", lambda p: False)
    monkeypatch.setattr(shell_gate.os.path, "isdir", lambda p: False)
    monkeypatch.setattr(shell_gate.glob, "glob", lambda pattern: [])
    assert facts_from_host(environ={}, platform="darwin", **kw).managed_policy is False
    monkeypatch.setattr(shell_gate.os.path, "exists", lambda p: p == "/Library/Application Support/ClaudeCode/managed-settings.json")
    assert facts_from_host(environ={}, platform="darwin", **kw).managed_policy is True
    monkeypatch.setattr(shell_gate.os.path, "exists", lambda p: False)
    monkeypatch.setattr(shell_gate.os.path, "isdir", lambda p: p == "/Library/Application Support/ClaudeCode/managed-settings.d")
    assert facts_from_host(environ={}, platform="darwin", **kw).managed_policy is True
    monkeypatch.setattr(shell_gate.os.path, "isdir", lambda p: False)
    monkeypatch.setattr(shell_gate.glob, "glob", lambda pattern: ["/Library/Managed Preferences/com.anthropic.claudecode.plist"] if "*" not in pattern else [])
    assert facts_from_host(environ={}, platform="darwin", **kw).managed_policy is True                  # a configuration profile counts
    monkeypatch.setattr(shell_gate.glob, "glob", lambda pattern: [])
    monkeypatch.setattr(shell_gate.os.path, "exists", lambda p: p == "/etc/claude-code/managed-settings.json")
    assert facts_from_host(environ={}, platform="linux", **kw).managed_policy is True


def test_facts_from_host_other_platforms_never_count_as_having_no_policy():
    assert facts_from_host(environ={}, platform="win32").managed_policy is True and facts_from_host(environ={}, platform="win32").backend is False


def test_facts_from_host_fails_closed_when_the_host_cannot_be_read(monkeypatch):
    monkeypatch.setattr(shell_gate, "backend_starts", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    facts = facts_from_host(exe="x", keys=CLI_KEYS, environ={}, platform="darwin")
    assert facts.killed is True and facts.backend is False and facts.program is False


def test_the_default_platform_is_this_one():
    assert facts_from_host(environ={"SUTRA_BUILDER_SHELL": "0"}).platform in (sys.platform, "linux")


# ---- the router -----------------------------------------------------------------------------------------------------------------------

def router_with(facts, rights=NARROWEST):
    router = Router({}, __import__("tests.connectors.test_node_builder_tools", fromlist=["policy"]).policy(), sleep=lambda s: None)
    router.node_rights = rights
    router.shell_facts = lambda: facts
    router.shell_accepts = lambda grant: True          # the program's own look at the settings has its own tests below
    return router


def test_the_router_offers_the_shell_only_on_a_yes_and_marks_the_grant(grant):
    yes = router_with(GOOD).tools_for(TAG, grant)
    assert "Bash" in yes.tools and yes.confined_shell is True
    for facts in (ShellFacts(), ShellFacts("darwin", False, None, True, False, False, True), ShellFacts("darwin", False, "0", True, True, False, True)):
        no = router_with(facts).tools_for(TAG, grant)
        assert "Bash" not in no.tools and "Bash" not in no.allow and no.confined_shell is False


def test_the_router_logs_the_reason_it_gave_no_shell(grant, caplog):
    with caplog.at_level(logging.INFO, logger="sutra_app.connectors.router"):
        router_with(ShellFacts("darwin", False, None, False, True, False, True)).tools_for(TAG, grant)
        router_with(GOOD).tools_for(TAG, grant)
    assert "not offered (backend_missing)" in caplog.text and "builder shell: offered" in caplog.text


def test_an_ordinary_run_is_returned_as_it_came_and_the_gate_is_not_asked(grant):
    """(h) The call of an ordinary run (no node in the tag, a router that is not a node's) keeps the engine's whole list, `Bash` included, exactly as before D592: this change does not widen it and
    does not narrow it. D612 says so as a known, older gap."""
    router = Router({}, __import__("tests.connectors.test_node_builder_tools", fromlist=["policy"]).policy(), sleep=lambda s: None)
    router.shell_facts = lambda: pytest.fail("the gate is asked for an ordinary run")
    plain = CallTag(function="W-1", role="builder")
    assert router.tools_for(plain, grant) is grant
    assert router.tools_for(plain, None) is None


def test_a_grant_the_engine_never_asked_a_shell_for_does_not_ask_the_gate(grant):
    router = router_with(GOOD)
    router.shell_facts = lambda: pytest.fail("no shell was asked for")
    no_shell = grant.model_copy(update={"tools": ("Read", "Write"), "allow": ("Read", "Write")})
    assert "Bash" not in router.tools_for(TAG, no_shell).tools


# ---- review round 2: the real probe runner, the closed defaults, the program check's cache ----------------------------------------------------

import stat as _stat
import threading


def test_run_gives_the_exit_status_and_minus_one_when_the_program_cannot_start_or_is_too_slow(monkeypatch):
    """Every other test hands `backend_starts` a fake runner; this is the real one. A probe that could not start must never read as success."""
    assert shell_gate._run([sys.executable, "-c", "pass"]) == 0
    assert shell_gate._run([sys.executable, "-c", "raise SystemExit(3)"]) == 3
    assert shell_gate._run(["/no/such/program/sutra-probe"]) == -1               # OSError: not found
    assert shell_gate._run(["a\0b"]) == -1                                      # ValueError: embedded null byte
    monkeypatch.setattr(shell_gate, "_PROBE_SECONDS", 0.3)
    assert shell_gate._run([sys.executable, "-c", "import time; time.sleep(30)"]) == -1      # TimeoutExpired


def test_the_probe_timeout_is_ten_seconds():
    assert shell_gate._PROBE_SECONDS == 10


def scripted(tmp_path, name, code):
    path = tmp_path / name
    path.write_text(f"#!/bin/sh\nexit {code}\n", encoding="utf-8")
    path.chmod(0o755)
    return str(path)


def test_backend_starts_with_the_real_runner_needs_a_program_that_really_starts_and_succeeds(tmp_path):
    ok, bad = scripted(tmp_path, "ok", 0), scripted(tmp_path, "bad", 1)
    unrunnable = tmp_path / "unrunnable"
    unrunnable.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    unrunnable.chmod(_stat.S_IRUSR | _stat.S_IWUSR)                              # on disk, but cannot be started
    assert backend_starts("linux", which=lambda n: {"bwrap": ok, "socat": "/x/socat"}.get(n)) is True
    assert backend_starts("linux", which=lambda n: {"bwrap": bad, "socat": "/x/socat"}.get(n)) is False
    assert backend_starts("linux", which=lambda n: {"bwrap": str(unrunnable), "socat": "/x/socat"}.get(n)) is False
    assert backend_starts("linux", which=lambda n: {"bwrap": "/no/such/bwrap", "socat": "/x/socat"}.get(n)) is False
    assert backend_starts("linux", which=lambda n: {"bwrap": ok}.get(n)) is False                  # no socat
    assert backend_starts("freebsd", which=lambda n: ok) is False


def test_facts_from_host_takes_a_probe_that_cannot_start_as_no_backend(tmp_path):
    """The whole path with the real runner: a `bwrap` that is not runnable is `backend False`, so the gate says backend_missing."""
    unrunnable = tmp_path / "bwrap"
    unrunnable.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    unrunnable.chmod(_stat.S_IRUSR | _stat.S_IWUSR)
    facts = facts_from_host(exe="", keys=CLI_KEYS, environ={}, platform="linux", which=lambda n: {"bwrap": str(unrunnable), "socat": "/x/socat"}.get(n))
    assert facts.backend is False


def test_every_field_of_the_default_facts_is_the_closed_value_on_its_own(grant):
    """One field at a time: a default that is flipped must show, even when another closed default would have refused the call anyway."""
    d = ShellFacts()
    assert (d.platform, d.killed, d.j2_sandbox, d.backend, d.program, d.managed_policy, d.peers_hidden) == ("", True, None, False, False, True, False)
    open_ = dict(platform="darwin", killed=False, j2_sandbox=None, backend=True, program=True, managed_policy=False, peers_hidden=True)
    for field, reason in (("killed", "kill_switch"), ("managed_policy", "managed_policy"), ("backend", "backend_missing"), ("program", "program_unverified"), ("platform", "platform"),
                          ("peers_hidden", "process_env_readable")):
        facts = ShellFacts(**{k: v for k, v in open_.items() if k != field})            # everything open but this one, left at its default
        assert decide(grant, TAG, facts).reason == reason, field


def test_program_knows_is_judged_per_set_of_names_not_per_file(tmp_path):
    """After a call that asked for one name, a call that asks for all of them must still find the others (it used to answer 'unknown' from the first call's cache)."""
    exe = tmp_path / "prog"
    exe.write_bytes(b"\x00alpha\x00beta\x00gamma\x00")
    assert program_knows(str(exe), ("alpha",)) is True
    assert program_knows(str(exe), ("alpha", "beta", "gamma")) is True
    assert program_knows(str(exe), ("alpha", "delta")) is False
    assert program_knows(str(exe), ("beta",)) is True and program_knows(str(exe), ("alpha", "beta", "gamma")) is True


def test_program_knows_keeps_a_bounded_cache_and_survives_two_threads(tmp_path):
    shell_gate._KNOWS.clear()
    files = []
    for i in range(40):
        f = tmp_path / f"p{i}"
        f.write_bytes(b"alpha")
        files.append(str(f))
    errors = []

    def work(chunk):
        try:
            for path in chunk:
                assert program_knows(path, ("alpha",)) is True
        except BaseException as exc:       # noqa: BLE001
            errors.append(exc)
    threads = [threading.Thread(target=work, args=(files[i::4] * 3,)) for i in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == [] and len(shell_gate._KNOWS) <= shell_gate._KNOWS_KEPT
