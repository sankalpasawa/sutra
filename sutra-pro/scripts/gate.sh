#!/usr/bin/env bash
# The merge gate: every test in this checkout, Python and JavaScript. Exit 0 only when all pass.
# Usage: scripts/gate.sh [pytest args]     (run it inside any worktree; it tests that worktree's code)
#
# Evidence for the two-level release (D514). With SUTRA_EVIDENCE_DIR set, this run also writes a pytest junit report and a
# signed-later leg fragment (scripts/release_evidence.py) into that folder, so the release gate can verify what ran without
# re-running it. With the variable unset the command is exactly what it always was, so a local run is unchanged.
#   SUTRA_EVIDENCE_DIR   where the junit and the leg fragment go (makes evidence emission happen)
#   SUTRA_EVIDENCE_LEG   the leg name, e.g. test:ubuntu-latest:1of4 (default: test)
#   SUTRA_EVIDENCE_COMMIT the commit the leg ran on (default: git HEAD)
#   SUTRA_SHARD_INDEX / SUTRA_SHARD_TOTAL  this shard of the suite (read by tests/conftest.py); recorded in the fragment
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
cd "$HERE"

PYTEST_EXTRA=()
if [ -n "${SUTRA_EVIDENCE_DIR:-}" ]; then
  mkdir -p "$SUTRA_EVIDENCE_DIR"
  leg="${SUTRA_EVIDENCE_LEG:-test}"
  safe=$(printf '%s' "$leg" | tr '/:' '__')
  junit="$SUTRA_EVIDENCE_DIR/junit-$safe.xml"
  rm -f "$junit"        # a report left by an earlier run must never stand in for this one if pytest dies before writing
  PYTEST_EXTRA=(--junitxml="$junit")
fi

# capture pytest's exit without aborting, so the leg fragment is written even for a failing run (it records the failures)
rc=0
"$HERE/scripts/py" -m pytest "${PYTEST_EXTRA[@]+"${PYTEST_EXTRA[@]}"}" "$@" || rc=$?

if [ -n "${SUTRA_EVIDENCE_DIR:-}" ]; then
  commit="${SUTRA_EVIDENCE_COMMIT:-$(git -C "$HERE" rev-parse HEAD 2>/dev/null || echo unknown)}"
  shard_args=()
  if [ -n "${SUTRA_SHARD_TOTAL:-}" ] && [ -n "${SUTRA_SHARD_INDEX:-}" ]; then
    shard_args=(--shard "${SUTRA_SHARD_INDEX}/${SUTRA_SHARD_TOTAL}")
  fi
  # evidence was asked for, so a leg without its fragment is not a passing leg: fail it rather than let the seal go without it
  if ! "$HERE/scripts/py" scripts/release_evidence.py leg \
      --out "$SUTRA_EVIDENCE_DIR" --leg "$leg" --commit "$commit" --junit "$junit" \
      "${shard_args[@]+"${shard_args[@]}"}" \
      --env "os=${RUNNER_OS:-$(uname -s)}" \
      --env "python=$("$HERE/scripts/py" -c 'import platform;print(platform.python_version())')"; then
    echo "gate: could not write the evidence fragment for $leg (pytest rc=$rc): failing this leg" >&2
    [ "$rc" -ne 0 ] || rc=1
  fi
fi
[ "$rc" -eq 0 ] || exit "$rc"

if ls tests/js/*.mjs >/dev/null 2>&1; then
  for f in tests/js/*.mjs; do
    echo "node $f"
    node "$f"
  done
fi
# the desktop app's own tests, when its dependencies are installed (CI installs them in its `desktop` job: npm ci --ignore-scripts in desktop/)
if [ -d desktop/node_modules ]; then
  echo "npm test (desktop)"
  (cd desktop && npm test)
fi
echo "gate: ok"
