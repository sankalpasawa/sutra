#!/usr/bin/env bash
# The legacy J2 scripts as a parallel gate (work package E5, engine design 9; J2's own run_checks.sh is the model).
#
#   scripts/engine_gate.sh            change_test.py and realization_test.py, each in its own throw-away copy of tests/engine/legacy (the
#                                     scripts import j2_flow_test.py's helpers and write runs and memory while they run), at the same time;
#                                     exit 0 only when both pass
# D785: j2_flow_test.py --fast (and --browser) no longer runs here: it drives J2's page flow (website runs throughout), which no run takes
# since D780; its helpers stay for the two scripts above.
#
# What counts as green: exit 0 and "N checks passed" with N at least the number tests/engine/legacy/EXPECTED.json records.
# ENGINE_GATE_LEGACY_DIR and ENGINE_GATE_PY replace the script folder and the Python wrapper (the tests of this script use stand-ins).
set -u
HERE=$(cd "$(dirname "$0")/.." && pwd)
LEGACY=${ENGINE_GATE_LEGACY_DIR:-$HERE/tests/engine/legacy}
PY=${ENGINE_GATE_PY:-$HERE/scripts/py}
TMP=${TMPDIR:-/tmp}

mirror() {   # a throw-away copy of the script folder (no caches)
  local d
  d=$(mktemp -d "${TMP%/}/engine-gate-XXXXXX") || exit 2
  (cd "$LEGACY" && tar -cf - --exclude __pycache__ .) | (cd "$d" && tar -xf -)
  echo "$d"
}

run_job() {  # run_job NAME COPY SCRIPT ARGS...  -> COPY/NAME.log and COPY/NAME.exit
  local name=$1 copy=$2
  shift 2
  ( cd "$copy" && "$PY" -u "$@" > "$name.log" 2>&1; echo $? > "$name.exit" )
}

if [ ! -f "$LEGACY/EXPECTED.json" ]; then echo "engine gate: $LEGACY/EXPECTED.json is missing" >&2; exit 2; fi
expected() { "$PY" -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$LEGACY/EXPECTED.json" "$1"; }
MIN_CHANGE=$(expected change_checks); MIN_REAL=$(expected realization_checks)

change=$(mirror); real=$(mirror)
echo "change:       $change/change.log"
echo "realization:  $real/realization.log"
run_job change "$change" change_test.py &
run_job realization "$real" realization_test.py &
wait

status=0
report() {   # report NAME COPY EXTRA-CHECK-RESULT
  local name=$1 copy=$2 code ok
  code=$(cat "$copy/$name.exit" 2>/dev/null || echo 99)
  ok=$(grep -c ' ok$' "$copy/$name.log" 2>/dev/null || true)
  echo "$name: exit $code, $ok lines ending ' ok'"
  if [ "$code" != 0 ]; then
    grep -A8 Traceback "$copy/$name.log" | tail -9
    tail -n 3 "$copy/$name.log"
    status=1
  fi
}
check_count() {  # check_count NAME COPY MIN
  local name=$1 copy=$2 min=$3 n
  report "$name" "$copy"
  if [ "$(cat "$copy/$name.exit")" = 0 ]; then
    n=$(grep -Eo '[0-9]+ checks passed' "$copy/$name.log" | tail -n 1 | grep -Eo '^[0-9]+')
    if [ -z "$n" ] || [ "$n" -lt "$min" ]; then echo "$name: '${n:-no} checks passed' is below the recorded $min"; status=1; fi
  fi
}
check_count change "$change" "$MIN_CHANGE"
check_count realization "$real" "$MIN_REAL"

if [ "$status" = 0 ]; then rm -rf "$change" "$real"; echo "engine gate: ok"; else echo "engine gate: FAILED (logs are in the folders above)"; fi
exit $status
