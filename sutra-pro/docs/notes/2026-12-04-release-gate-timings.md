# Release gate timings — real trials (D514)

Every number here was measured, not estimated. Where a figure could not be measured on this machine (the CI matrix's own
wall-clock), it says so and gives the formula and its measured inputs instead of a made-up number.

Reproduce: `scripts/py scripts/bench_release_gate.py --iters 100 --shard-proxy` (gate numbers need no network or GitHub).

**Machine:** the owner's Mac (Apple silicon), Python 3.11.14, warm filesystem/uv caches. **Not** a GitHub runner — the CI
matrix numbers below are explicitly marked as projections, because GitHub Actions could not be run from here.

## Headline

The final release gate promotes a prevalidated wheel in a **median 10.8 ms in process / 75 ms as a full CLI call** (the CLI
figure includes Python interpreter start and module import), against the real 10 MB wheel and a 12-leg signed evidence
document. That is about **130× under the 10-second budget.** The whole point of the two-level design — verify-and-promote
instead of rebuild-and-retest — holds with a very wide margin.

## Gate: verify + promote (Level B)

Two runs, both real: (A) the actual wheel from `uv build` (10,006,294 bytes), evidence pinned to the repo's real HEAD; (B)
the committed bench with a crafted ~10 MB wheel (10,486,099 bytes). Each row is the wall-clock of one full gate run (load →
signature → commit → tests → artifacts → compat → smoke → promote), including sha256 of the whole wheel.

| Trial | n | min | median | p95 | max |
|---|---|---|---|---|---|
| A. in-process gate, real built wheel | 100 | 10.3 ms | **10.8 ms** | 11.7 ms | 13.1 ms |
| A. in-process gate, internal `elapsed_s` (monotonic) | 30 | 10.7 ms | 11.3 ms | 11.9 ms | 12.9 ms |
| A. full CLI subprocess, real built wheel | 30 | 71.9 ms | **75.3 ms** | 80.7 ms | 82.7 ms |
| B. in-process gate, crafted 10 MB wheel | 100 | 7.7 ms | 8.6 ms | 9.4 ms | 12.9 ms |
| B. full CLI subprocess, crafted 10 MB wheel | 33 | 71.7 ms | 75.4 ms | 77.9 ms | 84.8 ms |

- The in-process figure is the gate logic itself; the ~65 ms gap up to the CLI figure is Python interpreter start plus
  importing the modules, paid once per invocation. In CI the gate is one `scripts/py` call, so the CLI figure is the honest
  end-to-end number: **~75 ms, p95 ~81 ms.**
- The gate is dominated by hashing the wheel (one sha256 of ~10 MB) and parsing a ~5.5 KB JSON; there is no network, no
  install, no test run. Growth is linear in wheel size, so even a 100 MB artifact stays far under a second.

## Gate: abort paths (release preserved)

A failed check must also be fast, and it must promote nothing. Measured, full CLI:

| Trial | n | median | behaviour |
|---|---|---|---|
| abort — wrong candidate commit | 20 | **60–65 ms** | exit 1, nothing written to the out dir, gate report names stage `commit` |
| abort — bad signature / tampered evidence | — | ~CLI start + one HMAC | stage `signature`; proven in `tests/release/test_release_gate.py` |
| abort — tampered wheel (checksum) | — | ~one sha256 | stage `artifacts`; proven in tests |

The hard deadline was exercised in the test suite, not just the happy path: with `--deadline 0` the gate aborts as a timeout
(exit 4) before promoting; and with a stage monkeypatched to sleep past an 80 ms budget, the POSIX `SIGALRM` backstop cuts it
off mid-stage, records `failing_stage="tests"`, and promotes nothing (`test_a_single_overrunning_stage_is_cut_off_by_the_backstop`).

## Sharding (Level A) — real proxy, and the CI projection

GitHub Actions could not be run from here, so the CI wall-clock is a projection. What **was** measured: a deterministic,
offline 7-file subset of the suite, run as one job and then split four ways by the same nodeid sharding the CI matrix uses.

| | seconds |
|---|---|
| whole subset, 1 job | 8.33 |
| shard 1/4 | 5.66 |
| shard 2/4 | 1.90 |
| shard 3/4 | 2.61 |
| shard 4/4 | 5.13 |
| **slowest shard (the wall-clock when all four run at once)** | **5.66** |
| **measured reduction** | **1.47–1.64×** (varies with machine load) |

Honest caveats: this subset is only 7 files with very uneven weights (one file has 209 tests), and every shard pays a fixed
~0.2 s collection cost, so the split is far from ideal here. The real suite has far more tests and splits more evenly; the
modulo-by-nodeid split is balanced by test **count** by construction.

Projection for the CI `test` job (clearly labelled a projection):

```
per-leg wall-clock  ≈  fixed setup  +  (full suite time / shards)
fixed setup (measured here, warm cache): uv venv 0.01 s + uv pip install -e ".[dev]" 1.78 s ≈ 1.8 s
```

The matrix is 3 systems × 4 shards = **12 legs that run concurrently** (plus `desktop` ×3 and `package`, already concurrent
jobs with no `needs`). So the job's wall-clock goes from "one runner runs the whole suite" to "≈ 1.8 s setup + a quarter of
the suite", all legs at once. With the pre-change suite reported at ~40–52 min on one runner, a quarter-suite shard plus setup
projects to roughly a third of that per leg — but the exact figure depends on GitHub's runners and is deliberately not stated
as measured.

Why sharding is the right lever regardless of the exact multiple: the release no longer waits on validation at all. Level A
runs asynchronously on push/PR and leaves signed evidence; the release (Level B) verifies that evidence in ~75 ms. The 90-minute
`release.py` wait — the thing the founder flagged — is removed, not merely shortened.

## Full-suite collection

`pytest --collect-only` could not complete on this machine: the in-flight engine/vendoring migration (main is red) breaks
collection of several suites here. So the suite's exact test count and the CI matrix's own timings are not reproducible
locally; `sutra-pro-ci` remains the authoritative gate. The gate and sharding mechanisms above were measured on the parts that
do run offline, and the gate's own tests (`tests/release/test_release_gate.py`, `test_release_evidence.py`) are green.
