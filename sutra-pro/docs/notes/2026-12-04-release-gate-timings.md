# Release gate timings — real trials (D514)

Every number here was measured, not estimated. Where a figure could not be measured (the sharded CI matrix's own run time), it
says so and gives the formula and its measured inputs instead of a made-up number.

Reproduce the local figures: `scripts/py scripts/bench_release_gate.py --iters 100 --shard-proxy` (no network, no GitHub).
The CI figures come from `sutra-pro-ci` runs on GitHub, by run id.

**Machine for local trials:** the owner's Mac (Apple silicon), Python 3.11.14, warm filesystem/uv caches. **Not** a GitHub
runner.

## Headline

The final release gate promotes a prevalidated wheel in a **median 10.8 ms in process / 75 ms as a full CLI call** (the CLI
figure includes Python interpreter start and module import), against the real 10 MB wheel and a 12-leg signed evidence
document. That is about **130× under the 10-second budget.** This measures the gate's **verification plus the local copy** of the wheel, which is the whole of the 10-second budget; it is not the workflow's end-to-end time (dispatch to wheel attached), which is dominated by runner start, the artifact downloads and the release upload and was not measured. The whole point of the two-level design — verify-and-promote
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

## Sharding (Level A)

**The split.** `tests/conftest.py` shards by test FILE, never by single test: a module's tests stay in one leg and in their
collection order, so module- and class-scoped fixtures (41 modules have them — a live app running a task chain, a `uv build`)
are built once per system, and a module's ordered steps behave exactly as unsharded. Files are packed largest-first into the
shard holding the fewest tests so far. `tests/test_sharding.py` proves every test runs in exactly one shard, no file is split,
in-file order is kept, and nothing is deselected without usable shard variables.

**Balance on the real suite — measured from collection.** The full suite collects on this machine: **441 files, 15,293 tests,
no collection errors.** Packed into four shards: **[3823, 3823, 3823, 3824] tests — max/ideal 1.000.** The largest file
(`tests/engine/test_engine_patches.py`) holds 595 tests, 3.9% of the suite, so no single file bounds a shard by count.

**Real CI durations of the unsharded `test` job** (GitHub runs of `sutra-pro-ci` before this change):

| run | commit | ubuntu | macOS | Windows | state |
|---|---|---|---|---|---|
| 45356245868 | 6430938b (last green, 2026-11-24) | 15.4 min | 20.6 min | **26.9 min** | all passed |
| 47300113314 | bab6eb99 (this PR's base, 2026-12-04) | 43.4 min | 56.6 min | **60.2 min**, cancelled at the 60-min limit | red |

The red run is about 2.2–2.8× slower than the green one: each failing test is retried twice (`--reruns 2 --reruns-delay 3`)
and failing engine tests can run into the 180 s per-test timeout.

**Measured on GitHub — the first sharded run of this PR** (run 47315052495, same red base, ubuntu; it used an earlier per-test
split that the triage below replaced, so read it as "what four shards do", not as the shipped split's final number):

| ubuntu `test` | job time | pytest |
|---|---|---|
| unsharded (run 47300113314) | 43.4 min | 43:00 — 43 failed, 14,195 passed, 102 reruns |
| shard 1/4 | 13.7 min | 13:02 |
| shard 2/4 | 6.6 min | 6:08 |
| shard 3/4 | **15.4 min** | 14:56 |
| shard 4/4 | 10.9 min | 10:29 |
| **critical path** | **43.4 → 15.4 min (2.8×)** | |

Time balances worse than count (6.6 to 15.4 min for ~3,820 tests each): failing tests are retried twice and engine tests are
slow, and neither is spread evenly. Time-weighted packing, from the junit durations the evidence already records, is the
natural next refinement. On a green suite the legs are shorter still: unsharded, the last green commit took 15.4 / 20.6 / 26.9
min (ubuntu / macOS / Windows). Fixed setup per leg, measured locally with a warm cache: `uv venv` 0.01 s + `uv pip install -e
".[dev]"` 1.78 s.

**Measured on GitHub — the shipped per-file split** (runs 47318556242 push and 47318561129 pull_request, commit `adc5a5d0`, same
red base). Slowest shard, job time:

| OS | unsharded (47300113314) | file split, push run | file split, PR run | queued before starting (max) |
|---|---|---|---|---|
| ubuntu | 43.4 min | 13.7 min | 12.4 min | 7.8 min |
| macOS | 56.6 min | 21.0 min | 20.9 min | **15.7 min** |
| Windows | 60.2 min, cancelled at the limit, nothing reported | 22.0 min | 26.3 min | 0.7 min |

Against the same base the file split adds no failure on ubuntu or macOS (one timing-flaky test failed in one of the two identical
runs and passed in the other), and the nine tests the per-test split broke all ran and passed (their junit, from the legs' own
evidence artifacts). Windows finishes and reports for the first time since the migration: 140 failures, none in a file D514 touches.

The queueing column is a cost this PR makes visible: a push to a branch with an open pull request starts two runs (push and
pull_request), 32 jobs, and the account's concurrent-job capacity (20 ran at once) makes the rest wait; macOS, with the fewest
runners, waited longest. Making the two runs of one branch share a concurrency group would halve it (a follow-up).

The job's limit is 45 minutes per shard (it was 60 for the whole suite): the slowest Windows shard took 26.3 min on the red base,
where every failure is retried twice, so 30 would have left too little room.

**The triage that changed the split.** That first run used a per-test (modulo-by-nodeid) split, which puts consecutive tests in
different legs. Compared with the unsharded baseline on the same commit, the ubuntu shards failed **9 tests the baseline
passed** — e.g. `test_engine_paths.py::test_llm_reset_puts_it_back_part_two`, which asserts state its preceding test leaves in a
module-level `_STATE` dict, and seven `test_engine_patches.py` p7/p8/p9/p42 tests. All nine pass when their files run whole
(verified locally), which is what the file split does. Every other failure on the PR is the base commit's existing red, and one
base failure (`test_workflows_yaml.py::test_ci_is_named…`) is fixed by this PR.

**Executed proxy — an offline 7-file subset,** run as one job and as four file shards:

| file | tests | alone | shard |
|---|---|---|---|
| test_workflows_yaml.py | 209 | 1.35 s | 1 |
| test_release_tag.py | 138 | 1.20 s | 2 |
| test_check_wheel.py | 80 | **6.42 s** | 3 |
| test_release_evidence.py, test_release_gate.py, test_diagram_decisions.py, test_build_plan.py | 45 | 2.25 s | 4 |

Whole subset in one job 8.3–8.4 s; slowest shard 6.8 s → **1.23×.** One file bounds it: `test_check_wheel.py` builds a real
wheel in a module-scoped fixture. A per-test split measured 1.47–1.64× on the same subset, but only by running that `uv build`
in several legs at once — and it would split modules whose tests share state — so it was rejected (D514, rejected (e)). Seven
files is the worst case for file packing; the real suite's 441 files pack near-perfectly by count (above).

**Why sharding is the right lever regardless of the exact multiple:** validation no longer has to sit between the owner and a
release. Level A runs on every push and pull request and leaves signed evidence; the gate verifies it in ~75 ms. That removes the
90-minute `release.py` wait only once the release flow uses the gate — which D514 leaves to the release work (who owns the wheel
assets, validating the version commit before it is tagged, where the key lives). Until then `release.py` still waits for CI, and
sharding is what shortens that wait.

## Correction (made during CI triage, 2026-12-04)

The first version of this note said the full suite "could not be collected locally". That was wrong. The zero count came from
parsing `pytest --collect-only -q`: with `pyproject.toml`'s `addopts = "-q"` that becomes `-qq`, which prints `file: N` per
file instead of node ids. The suite collects cleanly; the migration breaks tests at run time, not at collection. The same
triage replaced the first per-test shard split with the per-file split above.
