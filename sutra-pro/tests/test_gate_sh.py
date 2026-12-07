"""scripts/gate.sh, the local merge gate: pytest, then the JavaScript tests, then `gate: ok`.

The real gate.sh runs in a temporary copy of the layout it expects (scripts/gate.sh beside scripts/py), with a stand-in for
scripts/py that notes its arguments and exits with FAKE_PYTEST_RC. Proved: the arguments reach pytest; pytest's failure is the
gate's failure, with pytest's own code, and nothing after it runs (no JavaScript test, no `gate: ok`); a JavaScript test that
fails fails the gate; and a green run says `gate: ok`. (The signed-evidence emission of D514 was removed with the dormant
release gate, D567: the gate has no environment variable.)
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
# a stand-in for scripts/py: gate.sh only calls `scripts/py -m pytest ...`
echo "pytest $*" >> "$FAKE_LOG"
exit "${FAKE_PYTEST_RC:-0}"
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


def gate(tree, *args, **env):
    log = tree / "calls.log"
    clean = {k: v for k, v in os.environ.items() if not k.startswith(("SUTRA_", "PYTEST", "FAKE_"))}
    clean.update(env, FAKE_LOG=str(log))
    done = subprocess.run(["bash", str(tree / "scripts" / "gate.sh"), *args], cwd=tree, env=clean, capture_output=True, text=True)
    calls = log.read_text().splitlines() if log.exists() else []
    return done.returncode, done.stdout + done.stderr, calls


def js_test(tree, name, body):
    folder = tree / "tests" / "js"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(body)


def test_a_green_gate_passes_its_arguments_to_pytest_and_says_ok(tree):
    code, out, calls = gate(tree, "-k", "something", "tests/x")
    assert code == 0 and out.strip().endswith("gate: ok")
    assert calls == ["pytest -m pytest -k something tests/x"]


def test_a_failing_pytest_fails_the_gate_with_its_own_code_and_nothing_after_it_runs(tree):
    js_test(tree, "after.mjs", "console.log('the javascript test ran')\n")
    code, out, calls = gate(tree, FAKE_PYTEST_RC="3")
    assert code == 3 and "gate: ok" not in out
    assert "javascript test ran" not in out and "node tests/js/after.mjs" not in out, "a red pytest stops the gate before the JavaScript tests"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_javascript_tests_run_after_pytest_and_a_failing_one_fails_the_gate(tree):
    js_test(tree, "a.mjs", "console.log('a ran')\n")
    code, out, _ = gate(tree)
    assert code == 0 and "node tests/js/a.mjs" in out and "a ran" in out and out.strip().endswith("gate: ok")
    js_test(tree, "b.mjs", "process.exit(7)\n")
    code, out, _ = gate(tree)
    assert code == 7 and "gate: ok" not in out
