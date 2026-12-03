#!/bin/bash
# input-file-verification-lint.sh — Stop-event hook for cap-119 (input_file_verification).
#
# WHAT: Soft post-response lint. Reads the Stop event payload from stdin, extracts
# the last assistant message text from the transcript, and flags a STALE "the input
# file is missing / not there yet" assertion that is NOT accompanied by a fresh
# filesystem check in the same turn.
#
# WHY: A Sutra-derived agent kept reporting a token file "missing" after the user
# added it, because its brief hard-asserted "not in the folder yet" and it never
# re-checked disk. cap-119 forbids reusing a prior "missing" verdict and mandates a
# re-check of the exact path. This lint makes that behavior-verified, not just
# policy-visible (mirrors csm-cap118-lint.sh; evidence bar: 100-turn audit, <5% FP).
#
# DESIGN:
# - Signal = (>=1 stale-missing assertion) AND (NO fresh-check marker anywhere in the
#   turn). A genuine "absent right now (checked this turn)" is allowlisted by the
#   presence of a check marker, so correct reports never fire.
# - Log to .enforcement/cap119-lint.jsonl (not stderr by default — prevents fatigue).
#   LINT_VERBOSE=1 enables stderr emission.
# - Allowlist: quoted lines, past-bug / existing-reality descriptions.
#
# Kill-switches:
#   CAP119_LINT_DISABLED=1
#   ~/.input-file-verification-lint-disabled (file presence)
#
# Build-layer: L0 fleet (sutra/marketplace/plugin/hooks/). Fail-open: exit 0 always.

set -u   # not -e: soft-fail (never block Stop event)

[ "${CAP119_LINT_DISABLED:-0}" = "1" ] && exit 0
[ -f "$HOME/.input-file-verification-lint-disabled" ] && exit 0

PROJ="${CLAUDE_PROJECT_DIR:-$PWD}"
LOG_DIR="$PROJ/.enforcement"
LOG_FILE="$LOG_DIR/cap119-lint.jsonl"

# Read Stop event JSON from stdin
PAYLOAD="$(cat 2>/dev/null || echo '{}')"

TRANSCRIPT=$(echo "$PAYLOAD" | jq -r '.transcript_path // empty' 2>/dev/null)
[ -z "$TRANSCRIPT" ] && exit 0
[ ! -f "$TRANSCRIPT" ] && exit 0

# Last assistant text turn (.jsonl: one turn per line)
LAST_TEXT=$(jq -r 'select(.type=="assistant") | .message.content[]? | select(.type=="text") | .text' "$TRANSCRIPT" 2>/dev/null | tail -200)
[ -z "$LAST_TEXT" ] && exit 0

# Stale-missing assertions (from sutra-defaults.json:.input_file_verification.lint_patterns_to_flag)
declare -a PATTERNS=(
  'not in the folder yet'
  'not there yet'
  'still missing'
  'has not been added yet'
  'file is still not'
)

# A fresh-check marker ANYWHERE in the turn clears the signal (the agent did verify).
CHECK_MARKERS='test -s|test -f|\bstat\b|\bls -|re-check|rechecked|checked the path|on disk|present and non-empty|exists at|verified the path|i added it.{0,40}(re-?check|now|checking)'

if echo "$LAST_TEXT" | grep -qiE "$CHECK_MARKERS" 2>/dev/null; then
  exit 0
fi

declare -a HITS=()
declare -a HIT_LINES=()
for pattern in "${PATTERNS[@]}"; do
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    # Allowlist: quotes / attribution
    case "$line" in
      ">"*|*'said:'*|*'wrote:'*|*'the brief says'*|*'brief said'*) continue ;;
    esac
    # Allowlist: describing a past bug or existing reality, not concluding current state
    if echo "$line" | grep -qiE '\b(was|were|used to|previously|earlier|the bug|old behaviou?r|before the fix|historically)\b' 2>/dev/null; then
      continue
    fi
    HITS+=("$pattern")
    HIT_LINES+=("${line:0:160}")
    break
  done < <(echo "$LAST_TEXT" | grep -iE "$pattern" 2>/dev/null | head -5)
done

HIT_COUNT=${#HITS[@]}
if [ "$HIT_COUNT" -lt 1 ]; then
  exit 0
fi

mkdir -p "$LOG_DIR" 2>/dev/null
TS=$(date -u +%Y-%m-%dT%H:%M:%SZ)
HITS_JSON=$(printf '%s\n' "${HITS[@]}" | jq -R . | jq -sc .)
LINES_JSON=$(printf '%s\n' "${HIT_LINES[@]}" | jq -R . | jq -sc .)
jq -nc --arg ts "$TS" --arg hc "$HIT_COUNT" --argjson hits "$HITS_JSON" --argjson lines "$LINES_JSON" \
  '{ts:$ts, action:"CAP119_LINT_HIT", hit_count:($hc|tonumber), patterns:$hits, sample_lines:$lines, schema:"input_file_verification"}' \
  >> "$LOG_FILE" 2>/dev/null

if [ "${LINT_VERBOSE:-0}" = "1" ]; then
  echo "[Sutra·cap-119] LINT: a 'file missing' claim appears with no fresh path check this turn: ${HITS[*]}" >&2
  echo "[Sutra·cap-119] Re-check the exact path (test -s) before concluding. Logged to $LOG_FILE; soft-warn only, exit 0." >&2
fi

exit 0
