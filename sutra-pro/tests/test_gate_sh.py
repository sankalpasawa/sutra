"""scripts/gate.sh, the merge gate, with and without release evidence (D514).

The real gate.sh runs in a temporary copy of the layout it expects (scripts/gate.sh beside scripts/py), with a stand-in for
scripts/py: its pytest writes a junit report and exits with FAKE_PYTEST_RC, and its `release_evidence.py leg` exits with
FAKE_LEG_RC and notes that it ran. Proved: without SUTRA_EVIDENCE_DIR the gate is the plain gate (no junit, no fragment);
pytest's failure is the gate's failure; with evidence asked for, a fragment that cannot be written fails a leg whose tests
passed (a leg without its fragment is not a passing leg); and a junit left by an earlier run is removed before pytest runs,
so it can never stand in for a run that died early.
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]

pytestmark = pytest.mark.skipif(sys.platform == "win32", reason="runs gate.sh under bash with a shell stand-in for scripts/py")

STUB = r"""#!/usr/bin/env bash
# a stand-in for scripts/py: enough of pytest and of release_evidence.py for gate.sh's control flow
case " $* " in
  *" -m pytest "*)
    echo "pytest $*" >> "$FAKE_LOG"
    if [ -z "${FAKE_NO_JUNIT:-}" ]; then
      for arg in "$@"; do
        case "$arg" in --junitxml=*) printf '<testsuite tests="1" failures="0" errors="0" skipped="0"><testcase classname="t" name="a"/></testsuite>' > "${arg#--junitxml=}";; esac
      done
    fi
    exit "${FAKE_PYTEST_RC:-0}";;
  *"release_evidence.py leg"*)
    echo "leg $*" >> "$FAKE_LOG"
    exit "${FAKE_LEG_RC:-0}";;
  *" -c "*)
    echo "3.11.0";;
esac
"""


@pytest.fixture
def tree(tmp_path):
    root = tmp_path / "product"
    (root / "scripts").mkdir(parents=True)
    shutil.copy(ROOT / "scripts" / "gate.sh", root / "scripts" / "gate.sh")
    (root / "scripts" / "py").write_text(STUB)
    for name in ("gate.sh", "py"):
        (root / "scripts" / name).chmod(0o755)
    return root


def gate(tree, **env):
    log = tree / "calls.log"
    clean = {k: v for k, v in os.environ.items() if not k.startswith(("SUTRA_", "PYTEST", "FAKE_"))}
    clean.update(env, FAKE_LOG=str(log), SUTRA_EVIDENCE_COMMIT="c" * 40)
    done = subprocess.run(["bash", str(tree / "scripts" / "gate.sh")], cwd=tree, env=clean, capture_output=True, text=True)
    calls = log.read_text().splitlines() if log.exists() else []
    return done.returncode, done.stdout + done.stderr, calls


def test_without_evidence_the_gate_is_the_plain_gate(tree):
    code, out, calls = gate(tree)
    assert code == 0 and "gate: ok" in out
    assert len(calls) == 1 and "--junitxml" not in calls[0], "no junit is asked for"
    assert not any(c.startswith("leg ") for c in calls) and not (tree / "evidence").exists()


def test_a_failing_pytest_fails_the_gate_with_its_own_code_and_still_writes_the_fragment(tree):
    code, out, calls = gate(tree, SUTRA_EVIDENCE_DIR="evidence", SUTRA_EVIDENCE_LEG="test:x:1of4", FAKE_PYTEST_RC="1")
    assert code == 1 and "gate: ok" not in out
    assert any(c.startswith("leg ") for c in calls), "the failures are recorded in the leg's fragment"


def test_a_passing_leg_whose_fragment_cannot_be_written_fails(tree):
    code, out, calls = gate(tree, SUTRA_EVIDENCE_DIR="evidence", SUTRA_EVIDENCE_LEG="test:x:1of4", FAKE_LEG_RC="1")
    assert code == 1, out
    assert "could not write the evidence fragment for test:x:1of4" in out and "gate: ok" not in out


def test_a_passing_leg_with_its_fragment_passes_and_names_its_shard(tree):
    code, out, calls = gate(tree, SUTRA_EVIDENCE_DIR="evidence", SUTRA_EVIDENCE_LEG="test:x:2of4",
                            SUTRA_SHARD_INDEX="2", SUTRA_SHARD_TOTAL="4")
    assert code == 0 and "gate: ok" in out
    leg = next(c for c in calls if c.startswith("leg "))
    assert "--leg test:x:2of4" in leg and "--shard 2/4" in leg and f"--commit {'c' * 40}" in leg
    assert (tree / "evidence" / "junit-test_x_2of4.xml").exists()


def test_a_junit_left_by_an_earlier_run_is_removed_before_pytest_runs(tree):
    stale = tree / "evidence" / "junit-test_x_1of4.xml"
    stale.parent.mkdir()
    stale.write_text("<testsuite tests='9' failures='0' errors='0' skipped='0'/>")
    gate(tree, SUTRA_EVIDENCE_DIR="evidence", SUTRA_EVIDENCE_LEG="test:x:1of4", FAKE_NO_JUNIT="1", FAKE_PYTEST_RC="2")
    assert not stale.exists(), "a run that wrote no report must not be described by the previous run's report"
