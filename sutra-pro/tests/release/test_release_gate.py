"""scripts/release_gate.py (D514): the final release gate verifies prevalidated evidence and promotes a prebuilt artifact
under a hard wall-clock deadline.

Proved here: the happy path promotes and writes a signed promotion record; every failed check aborts at the right named
stage and promotes NOTHING (the current release is preserved); the deadline aborts a run that overruns, even one whose
single stage overruns (the SIGALRM backstop); and the CLI writes a gate report and returns the documented exit code on
every outcome. Timings are asserted only against a generous ceiling, never a flaky lower bound.
"""
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import release_evidence as ev                                                   # noqa: E402
import release_gate as gate                                                     # noqa: E402

COMMIT = "a" * 40
OTHER = "b" * 40
KEY = b"a-gate-key-for-tests"
VERSION = "0.9.0"


def _wheel(path: Path, *, name="sutra-pro", version=VERSION):
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr(f"sutra_pro-{version}.dist-info/METADATA", f"Metadata-Version: 2.1\nName: {name}\nVersion: {version}\n")
        zf.writestr("sutra_app/__init__.py", f"__version__ = '{version}'\n")
    return path


@pytest.fixture
def world(tmp_path):
    """A signed evidence document, a crafted wheel that matches it, and the folders the gate reads and writes."""
    arts = tmp_path / "arts"
    arts.mkdir()
    wheel = _wheel(arts / f"sutra_pro-{VERSION}-py3-none-any.whl")
    junit = tmp_path / "junit.xml"
    junit.write_text('<testsuite tests="3" failures="0" errors="0" skipped="0">'
                     '<testcase classname="t.a" name="one"/><testcase classname="t.a" name="two"/>'
                     '<testcase classname="t.b" name="three"/></testsuite>')
    leg = ev.leg_fragment("test:ubuntu-latest:1of1", COMMIT, junit, shard="1/1", env={"os": "ubuntu-latest"})
    doc = ev.seal(COMMIT, [leg], mandatory=[leg["id"]], artifacts={wheel.name: ev.sha256_file(wheel)},
                  version=VERSION, python_requires=">=3.11", generated_at="now")
    evidence = tmp_path / "evidence.json"
    evidence.write_text(json.dumps(ev.sign(doc, KEY)))
    out = tmp_path / "out"
    return types(evidence=evidence, arts=arts, out=out, wheel=wheel, tmp=tmp_path)


class types:                                                                   # a tiny attribute bag (no import needed)
    def __init__(self, **kw):
        self.__dict__.update(kw)


def _gate(world, commit=COMMIT, **kw):
    kw.setdefault("key", KEY)
    kw.setdefault("require_version", VERSION)
    return gate.run_gate(world.evidence, commit, world.arts, world.out, **kw)


# ---------------------------------------------------------------- the happy path

def test_the_happy_path_promotes_and_writes_a_signed_promotion_record(world):
    report = _gate(world)
    assert report["decision"] == "promote", report
    assert report["promoted"] == [world.wheel.name]
    assert [s["stage"] for s in report["stages"]] == ["load", "signature", "schema", "commit", "tests", "artifacts", "compat", "smoke", "promote"]
    assert all(s["ok"] for s in report["stages"])
    # the promoted bytes are the verified bytes, and the record is itself signed
    assert (world.out / world.wheel.name).read_bytes() == world.wheel.read_bytes()
    record = json.loads((world.out / "promotion.json").read_text())
    assert ev.verify_signature(record, KEY)[0]
    assert record["commit"] == COMMIT


def test_the_happy_path_is_well_under_the_deadline(world):
    report = _gate(world)
    assert report["elapsed_s"] < 10.0 and report["elapsed_s"] < report["deadline_s"]


# ---------------------------------------------------------------- the failure paths (each names its stage, promotes nothing)

def _aborts_at(report, stage):
    assert report["decision"] == "abort" and report["failing_stage"] == stage, report


def test_a_wrong_key_aborts_at_signature(world):
    report = _gate(world, key=b"not-the-key")
    _aborts_at(report, "signature")
    assert not world.out.exists() or not (world.out / world.wheel.name).exists(), "nothing is promoted on a bad signature"


def test_evidence_from_another_commit_aborts_at_commit(world):
    _aborts_at(_gate(world, commit=OTHER), "commit")


def test_a_failed_mandatory_leg_aborts_at_tests(world):
    doc = json.loads(world.evidence.read_text())
    doc["legs"][0]["result"] = "failed"
    world.evidence.write_text(json.dumps(ev.sign({k: v for k, v in doc.items() if k != "signature"}, KEY)))
    _aborts_at(_gate(world), "tests")


def test_a_tampered_artifact_aborts_at_artifacts(world):
    world.wheel.write_bytes(world.wheel.read_bytes() + b"tampered")
    _aborts_at(_gate(world), "artifacts")


def test_a_version_the_tag_does_not_claim_aborts_at_compat(world):
    _aborts_at(_gate(world, require_version="1.2.3"), "compat")


def test_a_wheel_for_another_package_aborts_at_smoke(world):
    _wheel(world.wheel, name="totally-different", version=VERSION)                     # re-pin so checksum still matches
    doc = json.loads(world.evidence.read_text())
    body = {k: v for k, v in doc.items() if k != "signature"}
    body["artifacts"][world.wheel.name] = ev.sha256_file(world.wheel)
    world.evidence.write_text(json.dumps(ev.sign(body, KEY)))
    _aborts_at(_gate(world), "smoke")


def test_a_missing_artifact_folder_aborts_at_load(world):
    report = gate.run_gate(world.evidence, COMMIT, world.tmp / "nope", world.out, key=KEY, require_version=VERSION)
    _aborts_at(report, "load")


# ---------------------------------------------------------------- the hard deadline

def test_a_zero_budget_aborts_as_a_timeout_and_promotes_nothing(world):
    report = _gate(world, deadline_s=0.0)
    assert report["decision"] == "abort" and report["timed_out"] is True
    assert not (world.out / world.wheel.name).exists()


def test_a_single_overrunning_stage_is_cut_off_by_the_backstop(world, monkeypatch):
    import time
    real = ev.check_mandatory
    monkeypatch.setattr(ev, "check_mandatory", lambda doc, commit: time.sleep(0.5) or real(doc, commit))
    report = _gate(world, deadline_s=0.08)
    assert report["decision"] == "abort" and report["timed_out"] is True
    assert report["failing_stage"] == "tests"
    assert not (world.out / world.wheel.name).exists(), "an overrun promotes nothing"
    import sys as _sys
    if _sys.platform != "win32":
        # the stage sleeps 0.5 s; only the SIGALRM backstop can stop it near the 0.08 s budget. Without it the post-stage
        # guard would catch the overrun only after the full sleep, so elapsed would be ~0.5 s. This makes the test fail if
        # the backstop is removed.
        assert report["elapsed_s"] < 0.3, report["elapsed_s"]


# ---------------------------------------------------------------- commit existence against a real repo

def test_commit_existence_is_checked_when_a_repo_is_given(tmp_path):
    repo = tmp_path / "repo"
    repo.mkdir()
    env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@e", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@e"}
    run = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, env={**__import__("os").environ, **env})
    run("init", "-q")
    (repo / "f").write_text("x")
    run("add", "f")
    run("commit", "-qm", "one")
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    assert gate.stage_commit_exists(sha, repo, 5.0) == []
    assert gate.stage_commit_exists("0" * 40, repo, 5.0), "an unknown sha is reported"


# ---------------------------------------------------------------- the CLI writes a report and returns the documented code

def test_cli_promotes_writes_a_report_and_returns_zero(world, monkeypatch, capsys):
    monkeypatch.setenv("SUTRA_EVIDENCE_KEY", KEY.decode())
    code = gate.main(["--evidence", str(world.evidence), "--commit", COMMIT, "--artifact-dir", str(world.arts),
                      "--out", str(world.out), "--require-version", VERSION])
    assert code == gate.EXIT_PROMOTE
    report = json.loads((world.out / "gate-report.json").read_text())
    assert report["decision"] == "promote"
    assert "PROMOTE" in capsys.readouterr().out


def test_cli_returns_one_on_a_failed_check_and_four_on_a_timeout(world, monkeypatch):
    monkeypatch.setenv("SUTRA_EVIDENCE_KEY", KEY.decode())
    base = ["--evidence", str(world.evidence), "--artifact-dir", str(world.arts), "--out", str(world.out), "--require-version", VERSION]
    assert gate.main([*base, "--commit", OTHER]) == gate.EXIT_CHECK
    assert gate.main([*base, "--commit", COMMIT, "--deadline", "0"]) == gate.EXIT_TIMEOUT


# ---------------------------------------------------------------- hardening (pre-merge review)

@pytest.mark.parametrize("bad", [float("nan"), -1.0, float("inf")])
def test_a_deadline_that_is_not_a_finite_number_of_seconds_is_refused_not_switched_off(world, bad):
    report = _gate(world, deadline_s=bad)
    assert report["decision"] == "abort" and report["failing_stage"] == "load" and "deadline" in report["problems"][0]
    assert not (world.out / world.wheel.name).exists()


def test_the_cli_refuses_a_bad_deadline_as_a_usage_error(world, monkeypatch):
    monkeypatch.setenv("SUTRA_EVIDENCE_KEY", KEY.decode())
    base = ["--evidence", str(world.evidence), "--commit", COMMIT, "--artifact-dir", str(world.arts), "--out", str(world.out)]
    assert gate.main([*base, "--deadline", "nan"]) == gate.EXIT_USAGE
    assert gate.main([*base, "--deadline", "-3"]) == gate.EXIT_USAGE


def test_the_gate_runs_off_the_main_thread_without_raising(world):
    """signal handlers can only be installed on the main thread: elsewhere the gate keeps its before/after guards and still
    never raises."""
    import threading
    box = {}
    worker = threading.Thread(target=lambda: box.update(report=_gate(world)))
    worker.start()
    worker.join(30)
    assert box["report"]["decision"] == "promote"


def test_a_promotion_that_fails_halfway_leaves_nothing_behind(world, monkeypatch):
    second = world.arts / "notes.txt"
    second.write_text("second artifact")
    doc = json.loads(world.evidence.read_text())
    body = {k: v for k, v in doc.items() if k != "signature"}
    body["artifacts"][second.name] = ev.sha256_file(second)
    world.evidence.write_text(json.dumps(ev.sign(body, KEY)))
    real_replace = gate.os.replace
    moves = []

    def flaky_replace(src, dst):                           # fail on the SECOND move, after the first is already in out_dir
        moves.append(dst)
        if len(moves) == 2:
            raise OSError("disk full")
        return real_replace(src, dst)

    monkeypatch.setattr(gate.os, "replace", flaky_replace)
    report = _gate(world)
    assert report["decision"] == "abort" and report["failing_stage"] == "promote"
    leftovers = [p.name for p in world.out.iterdir() if p.name != "gate-report.json" and not p.name.startswith(".promote-")]
    assert leftovers == [], f"a file already moved into out_dir was rolled back; left: {leftovers}"
    assert not any(p.name.startswith(".promote-") for p in world.out.iterdir()), "the staging dir is removed"


def test_the_gate_restores_a_pre_existing_itimer(world):
    """run_gate arms its own ITIMER_REAL/SIGALRM; it must restore an outer one (pytest-timeout's per-test timer uses the same
    timer) rather than silently cancel it."""
    import signal
    import time
    if not hasattr(signal, "SIGALRM"):
        pytest.skip("POSIX only")
    fired = []
    old = signal.signal(signal.SIGALRM, lambda *a: fired.append(time.monotonic()))
    try:
        signal.setitimer(signal.ITIMER_REAL, 0.35)                 # an outer timer, as pytest-timeout sets
        report = _gate(world)                                      # arms + disarms its own alarm in ~10 ms
        assert report["decision"] == "promote"
        time.sleep(0.5)
        assert fired, "the gate cancelled the pre-existing ITIMER_REAL instead of restoring it"
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, old)
