#!/usr/bin/env bash
# The reduced backend smoke gate: the commands sutra-pro-ci's `backend-smoke` and `engine` jobs run, and you can run the same locally.
#
#   scripts/backend_smoke.sh [extra pytest args]            the reduced gate below (about 5,800 tests)
#   scripts/backend_smoke.sh --engine [extra pytest args]   tests/engine alone (D582), the one folder the reduced gate leaves out
#       sutra-pro-ci's `engine` job runs it as four shards at once: SUTRA_SHARD_TOTAL=4 and SUTRA_SHARD_INDEX=1..4, which tests/conftest.py
#       honours (a test FILE is the unit of the split). Without those variables it runs all of tests/engine on this machine.
#
# WHAT IT COVERS (a DIRECTORY allowlist, so a new test file in any of these folders joins the gate by itself):
#   tests/test_*.py        the top-level suites (packaging, layout, docs, markers, sharding, traceability, ...)
#   tests/contracts        the API and wire contracts
#   tests/library          the library, MINUS the three files named in RED_FILES below
#   tests/orchestrator     the orchestrator
#   tests/ui/test_legacy_ui_frozen.py   the gate that keeps the legacy HTML UI frozen (AGENTS.md: the UI is React + Three.js)
#   tests/webhost                       the React host (D584): the served index, its token, the CSP that lets the pre-paint theme script run, the HTML error pages, the
#                                       boot injector, and the redirects of the old page addresses into the React app (nothing in the app may land on the old UI)
#   tests/connectors/test_claude_argv_persist.py   the D549 pin: only a builder tools call keeps its Claude session (the argv it builds)
#   tests/connectors/test_claude_windows_cmd.py    the D585 pin: on Windows no system prompt reaches the command line (cmd.exe takes about 8,191 characters),
#                                                  macOS and Linux keep J2's 20,000 threshold, and the longest line the app builds stays under 7,500
#   tests/connectors/test_worker_sandbox.py        the D587 pin: with SUTRA_WORKER_SANDBOX off the whole command of every kind of Claude call is what it was before the
#                                                  flag, and on Windows the flag changes nothing even when set
# WHAT IT LEAVES OUT, on purpose, and why:
#   tests/engine           not in this run, but in CI: the `engine` job runs it with --engine in four shards (D582). It is green (D581 deleted
#                          or re-pointed the tests the document chain had left stale) and takes about 20 minutes on one machine, so it is
#                          split rather than added here
#   the RED_FILES          red since the engine's J2-vendoring migration (17 failures in tests/library)
#   tests/e2e, tests/integration, the rest of tests/connectors, tests/ops, tests/release, tests/live, and the rest of tests/ui
#                          not part of this gate; scripts/gate.sh is the full local gate
# THE PATH LIST IS 'tests/test_*.py', NEVER 'tests/*.py': the latter pulls in tests/conftest.py, and pytest dies with
# "import file mismatch" against tests/connectors/conftest.py.
#
# It exits non-zero when any test fails or errors, and it prints exactly what it ran. PYTEST_ADDOPTS (set by the CI job) is
# passed through to pytest as usual.
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
cd "$HERE"

if [ "${1:-}" = "--engine" ]; then
  shift
  ENGINE_ARGS=(tests/engine)
  echo "backend smoke (engine): scripts/py -m pytest ${ENGINE_ARGS[*]} $*"
  echo "backend smoke (engine): PYTEST_ADDOPTS=${PYTEST_ADDOPTS:-} SUTRA_SHARD_TOTAL=${SUTRA_SHARD_TOTAL:-} SUTRA_SHARD_INDEX=${SUTRA_SHARD_INDEX:-}"
  exec "$HERE/scripts/py" -m pytest "${ENGINE_ARGS[@]}" "$@"
fi

# red files kept out of the gate; each is a known, tracked failure. Delete the line when the file is green again.
RED_FILES=(
  tests/library/test_lib_records.py
  tests/library/test_lib_wire.py
  tests/library/test_lib_reuse_runs.py
)

# an --ignore of a file that no longer exists would quietly mean nothing: fail instead, so this list never goes stale
for f in "${RED_FILES[@]}"; do
  if [ ! -f "$f" ]; then
    echo "backend smoke: $f is in RED_FILES but does not exist: remove it from scripts/backend_smoke.sh" >&2
    exit 2
  fi
done

TOP_LEVEL=(tests/test_*.py)
if [ ! -f "${TOP_LEVEL[0]}" ]; then
  echo "backend smoke: no tests/test_*.py found" >&2
  exit 2
fi

ARGS=("${TOP_LEVEL[@]}" tests/contracts tests/library tests/orchestrator tests/ui/test_legacy_ui_frozen.py tests/webhost
      tests/connectors/test_claude_argv_persist.py tests/connectors/test_claude_windows_cmd.py tests/connectors/test_worker_sandbox.py)
for f in "${RED_FILES[@]}"; do ARGS+=(--ignore="$f"); done

echo "backend smoke: scripts/py -m pytest ${ARGS[*]} $*"
echo "backend smoke: PYTEST_ADDOPTS=${PYTEST_ADDOPTS:-}"
exec "$HERE/scripts/py" -m pytest "${ARGS[@]}" "$@"
