# Spec: a requirements.txt that names no package starts no install
Status: Refined   |   Task: install-no-packages   |   Date: 2026-12-01   |   Decision: D472   |   Patch: P56

Inputs: the owner's report of bug B4, stage 1's `impact.md` (section B4, written in the task `sutra-pro-pulse-run-bugs`), the code at b255deb1 on the branch `fix/install-no-packages`. Paths are under `sutra-pro/`. `j2.py` means `sutra_app/engine/j2.py` (every change to it is a numbered patch in `scripts/vendor_j2.py`; see C-12 for how the file itself is changed). `runenv.py` means `sutra_app/engine/runenv.py` (Sutra's own module).

## Problem

A build whose `requirements.txt` holds only comments gets an install step. In the beta run `j2-20261201-092252-e18f` (read from `~/.sutra-pro-beta`, `receipts.jsonl` line 87 only) the row reads, shortened: `{"type": "env_install", "workflow": "W-15", ..., "packages": [], "ok": false, "exit": 1, ..., "evidence": "installing the packages exited 1 (PermissionError: [Errno 1] Operation not permitted)"}`. Code had found no package and still made an environment and started pip. The install failed, the test rerun and the real run were then refused for that build ("its packages are not installed"), and the run spent two more workflows looking for the cause.

The crash in that row is the one D469 fixed (pip stopped at `os.getcwd()`); that beta build predates D469. D469 does not change the fact that pip is started with nothing to install.

## Goals

- A `requirements.txt` that names no package starts no install: no environment is made and pip is not started.
- The build then behaves as a build without a `requirements.txt`: its test rerun and its real run are not held back.
- The skipped install is on record in the run's files.

## Non-goals

- The D469 crash itself, and any change to D469's behaviour.
- Bugs B1 to B3 and B5 to B13 of `impact.md`.
- Any change to how packages are installed, cached or reported when at least one package is listed.
- Any change to which lines code refuses (options, links, paths, unpinned names).
- Any change to `prototypes/j2` (AGENTS.md "Stay in `sutra-pro/`").
- Any change to a model prompt.

## User scenarios

| # | scenario | today | after |
|---|---|---|---|
| S-1 | the builder writes a `requirements.txt` with comments only ("standard library only") | environment made, pip started; a failure blocks the test rerun and the real run | nothing installed, one record of the skip, the checks go on |
| S-2 | the builder writes an empty `requirements.txt` | as S-1 | as S-1 |
| S-3 | the builder writes `pulsedep==1.2.0` | installed, one receipt, one "Installed ..." line | unchanged |
| S-4 | the builder writes only `-r other.txt` | refused back to the builder, nothing installed | unchanged |

## Current behaviour

| # | behaviour | evidence |
|---|---|---|
| C-1 | `packages(text)` reads each line, cuts it at the first space followed by `#`, trims it, skips it when it is empty or starts with `#`, counts it as a package when the whole line is `name==version` (extras allowed), and as a bad line otherwise | runenv.py:102-114, `PINNED` at :44 |
| C-2 | `plan(folder)` returns None only when `requirements.txt` cannot be read. For any readable file, an empty one too, it returns a plan; with no package and no bad line the plan has `packages: []`, `ready: False` and `problem: ""` when an interpreter is found | runenv.py:122-150 |
| C-3 | `_env_install` skips only when there is no plan, the plan is ready, it has a problem, or its hash already failed in this run. A plan with `packages: []` passes all four, so `install` runs and an `env_install` row is written | j2.py:6370-6379 |
| C-4 | `install` never reads `p["packages"]` before it starts `python -m venv` and `pip install -r <file>`; it uses the list only in the success sentence | runenv.py:177-212, :226 |
| C-5 | While a plan exists and is not ready, the real run and the test rerun are not run, and the real run goes back to the build | `env_missing` j2.py:764-769, :1001, :1141; `_run_env` j2.py:6337-6341; `_env_stops_real_run` j2.py:6347-6349 |
| C-6 | With no plan (None) the form's own python runs the test rerun and the real run, and no install is tried | j2.py:1000-1006, :1140-1143, :6338-6339, :6371-6372 |
| C-7 | The only writer of an `env_install` row and event is `_env_install`, after its early return; `runenv.py` is given the built folder and the plan, never the run folder | j2.py:6375-6379; runenv.py:122, :168 |
| C-8 | The only reader of an `env_install` row reads its `type` and keeps the row as open JSON | sutra_app/library/records.py:353 |
| C-9 | A bad line is refused back to the builder before any install | j2.py:11849-11852, runenv.py:153-158 |
| C-10 | `test_p42_runenv_is_j2s_module_below_its_docstring` compares `runenv.py` with `prototypes/j2/j2_runenv.py` and allows one difference, D469's marked argument. `prototypes/j2/j2_runenv.py` is in this checkout, so the test runs here and is not skipped | tests/engine/test_engine_patches.py:4692-4704 |
| C-11 | `vendor_j2.py` lets no edit split an earlier one: after all edits every edit's `new` text must still be in the file. `_env_install` is wholly inside one P42 edit, so a change inside it is an amendment of that P42 text in place (as P48 and P52 did), and a patch needs one edit of its own to be listed for `j2.py` | scripts/vendor_j2.py:4778-4797, :3337-3398; sutra_app/engine/VENDORED.md:46, :50 |
| C-12 | `j2.py` is not regenerated: `vendor_j2.py --check` already fails on main, so since P47 each patch is written in `vendor_j2.py` and the same text is put into `j2.py` and `VENDORED.md` by hand, exactly as the script derives it. The line ranges in `VENDORED.md` are the script's (P42's `_run_env` to `_env_install` is recorded at j2.py:6186-6244 and stands at :6333-6388) | docs/DECISIONS.md:3253, :3288, :3296; sutra_app/engine/VENDORED.md:42 |
| C-13 | The vendor tests fix the list of patch ids (P1 to P52 without eleven numbers), require every listed id to be used by a file row, check `j2.py`'s recorded hash, and look for one mark per patch in the file | tests/engine/test_engine_vendor.py:149-151, :169-194, :197-209 |
| C-14 | `env_why` (requirements hash to why no environment was made) lives in memory on the run object. It is read only for a plan that exists and is not ready | j2.py:4025, :6340, :6371, :6383 |

Stage 1's two code references are correct. One addition: the list is also never checked inside `install` (C-4).

Not settled: whether pip exits 0 when its requirements file names nothing. `install` would record such an environment as ready (runenv.py:211-227), but the answer lies in pip's own code, which is not in this repository and was not run. Under FR-2 pip is never started for such a file, so the fix does not depend on it.

### Every caller

| function | caller | file:line |
|---|---|---|
| `runenv.packages` | `plan` | runenv.py:135 |
| `runenv.plan` | `real_run` | j2.py:1000 |
| `runenv.plan` | `sandbox_rerun` | j2.py:1140 |
| `runenv.plan` | `J2Run._run_env` (used by `_env_stops_real_run`, j2.py:6347, called at :6452) | j2.py:6337 |
| `runenv.plan` | `J2Run._env_install` (called from `_run_tools` at j2.py:11819 and :11853) | j2.py:6370 |
| `runenv.plan` | `_run_tools`, for `bad_lines` | j2.py:11849 |
| `runenv.plan` | the module's own command line | runenv.py:282 |
| `runenv.install` | `J2Run._env_install` | j2.py:6373 |
| `runenv.install` | tests, called directly | tests/engine/test_sandbox_runtime.py:333, tests/engine/test_engine_patches.py:4725 |

## Functional requirements

"Names no package" is defined by C-1 and nothing else: `packages()` returns no package and no bad line.

- FR-1. Each of these files names no package: a file of zero bytes; blank lines only; lines of spaces or tabs only; lines that start with `#`, with or without leading spaces; any mix of these, with `\n` or `\r\n` line ends.
- FR-2. For a file that names no package, no process is started by the install step: no `python -m venv`, no `pip install`, no `pip list`, and no sandbox command. No folder is made under `envs/` in the data folder.
- FR-3. For such a file, `sandbox_rerun` and `real_run` run the command with the python the command names, as they do for a folder without a `requirements.txt`. Neither returns "its packages are not installed".
- FR-4. For such a file, `_env_stops_real_run` does not send the real run back for missing packages. Its check of the script's imports still runs, as for a folder without a `requirements.txt`.
- FR-5. For such a file, `_env_install` returns `""`, so the build's checks run and nothing goes back to the builder.
- FR-6. The skip is recorded (owner, Q-1: yes). One row in `receipts.jsonl` with exactly these keys in this order: `type` (`"env_install"`), `workflow` (the workflow's id), `requirements_sha256` (sha256 of the file's bytes), `packages` (`[]`), `ok` (`true`), `exit` (`null`), `evidence` (`"requirements.txt names no package: nothing was installed"`), `t`, `by` (`"code"`). No `command`, `sandbox`, `stdout`, `stderr`, `seconds`, `python` or `installed` key. One `env_install` event by `code` reads `<workflow id>: <the evidence sentence>`.
- FR-7. The skip row and event are written at most once per run object for one content of `requirements.txt`, however many build attempts or workflows meet that file. The memory is `env_why` (C-14), the same one that keeps a failed install from being tried again; like it, it does not survive into a follow-up run, which may write its own row.
- FR-8. For such a file the install step posts no chat message at all: no "Installed ..." line, no warning, no info line (owner, Q-3: no).
- FR-9. An environment already cached for such a file by an earlier version is not used and not deleted; FR-3 holds with or without it.
- FR-10. A file with at least one bad line and no package is not "names no package": it is refused back to the builder with today's words and nothing is installed (C-9). This covers a file holding only `-r other.txt`, `-e .`, `--index-url ...`, a URL, a path, or an unpinned name. It also covers the three lines of Q-2, which stay bad lines as today (owner, Q-2): a comment after a byte-order mark, `name==1.0#x`, and a tab before `#`.
- FR-11. A file with at least one package line behaves exactly as today: the same processes with the same arguments and working folder (D469), the same receipt keys, the same "Installed ..." line, the same reuse of a cached environment, the same handling of a failed install.
- FR-12. A package line followed by a space and a comment (`pulsedep==1.2.0 # why`) still counts as one package, as today.
- FR-13. `plan` still returns None for a folder without a `requirements.txt`, and a file with packages and no interpreter still yields today's problem sentence.

## Non-functional requirements

- NFR-1. No model prompt changes; no golden is re-recorded (D249). Check: the existing prompt and golden tests pass unchanged.
- NFR-2. One decision, D472, has a `## D472 — ...` section in `docs/DECISIONS.md` and an entry in `docs/diagram/decisions.json`. Check: `tests/test_diagram_decisions.py`. D470 and D471 are not used.
- NFR-3. `j2.py` changes only as patch P56 in `scripts/vendor_j2.py` (one edit of its own, and one amendment of P42's text in place, C-11), with a P56 row in `sutra_app/engine/VENDORED.md` (D13). The lines changed in `j2.py` are exactly the lines `vendor_j2.py` derives (C-12). `vendor_j2.py` still builds (no exit 2), and `--check` names the same files before and after (it fails on main already). The vendor tests' id list becomes P1 to P56 without P53, P54 and P55 as well, and P56 has its mark (C-13). P53, P54 and P55 are not used.
- NFR-4. Every difference between `runenv.py` and `prototypes/j2/j2_runenv.py` is marked with its decision number, and `test_p42_runenv_is_j2s_module_below_its_docstring` allows exactly two: D469's marked argument and D472's one marked block in `plan`, each present once. The module docstring of `runenv.py` (lines 5-7 and 16-17) says what changed, and still passes `tests/engine/test_engine_vendor.py:377-387`.
- NFR-5. No owner name, login or absolute home path in any changed file. Check: `tests/test_ownership.py`.
- NFR-6. The new tests use made-up runs in pytest temp folders, the fake interpreter and fake sandbox of the `j2env` fixture, no network, no real run folder, no real mail or chat service.

## Acceptance criteria

The new tests sit in a file of their own, `tests/engine/test_install_no_packages.py`. They import the fixtures `j2env` and `env_run`, the helpers `p42_builder`, `p42_receipts`, `p42_system`, and `FT`, `P42_GOOD`, `p42_posix` from `test_engine_patches` (:4221-4294, :1301), as `tests/engine/test_agent_docs.py:19` imports `fresh_j2`. The fake interpreter log is `j2env.p42_log`. AC-1 to AC-5 and AC-9 are expected to fail on b255deb1 and pass after the fix; AC-6 to AC-8 pass before and after.

| # | Given | When | Then | maps to |
|---|---|---|---|---|
| AC-1 | a made-up build whose `requirements.txt` is, in turn: zero bytes; `\n\n`; spaces and a tab; `# standard library only\n`; `  # indented\r\n\r\n# two\r\n` | the workflow's turn runs (`_turn_workflow_agent`) | the fake log gains no `venv`, no `pip install` and no sandbox entry, no folder exists under the data folder's `envs/` named by the first 24 characters of the file's sha256 (runenv.py:136), the workflow is `done` and the builder was called once | FR-1, FR-2, FR-5 |
| AC-2 | the comments-only build of AC-1, with a test file that needs no package | the turn runs | the test rerun ran and passed, its evidence does not contain "not installed", and the fake log has no `run` entry for that test from an environment's python | FR-3 |
| AC-3 | the comments-only build, built and `done`, with a planned real run and the fake sandbox on | `_real_run_next` runs | the real run's receipt has `exit` 0 and no `env` key, the workflow did not fail with `real_run_setup`, and the output file exists in the made-up folder | FR-3, FR-4 |
| AC-4 | the comments-only build | the turn runs, then `_env_install` is called twice more on the same folder | `receipts.jsonl` holds exactly one `env_install` row; it matches FR-6 key by key; one `env_install` event exists; `_p_receipt` still gives `run_file.object` for the row | FR-6, FR-7 |
| AC-5 | the comments-only build | the turn runs | no system message starts with "Installed", no message is a warning, and no message holds "names no package" | FR-8 |
| AC-6 | a build whose `requirements.txt` is only `-r other.txt`, then only `-e .`, then only `--index-url https://example.invalid/simple` | the turn runs | each is refused to the builder with the "refused: requirements.txt may only name packages" sentence, no `pip install` entry, no skip row | FR-10 |
| AC-7 | a build whose file is `# why\npulsedep==1.2.0 # pinned\n\n` | the turn runs | one `venv` and one `pip install` entry, the row has `packages` `["pulsedep==1.2.0"]` and `exit` 0, and "Installed pulsedep==1.2.0 in ..." is posted | FR-11, FR-12 |
| AC-8 | the existing P42, P47, P48 and D469 tests of the file, and `tests/engine/test_sandbox_runtime.py` | they run unchanged | all pass | FR-11, FR-13 |
| AC-9 | a made-up ready environment record placed under `envs/` for the hash of a comments-only file | `sandbox_rerun` runs on that folder | the command ran with the python it names, and the environment folder still exists | FR-9 |
| AC-10 | the changed tree | `tests/test_diagram_decisions.py`, `tests/test_ownership.py`, `test_p42_runenv_is_j2s_module_below_its_docstring` and `tests/engine/test_engine_vendor.py` run | all pass; the vendor tests list P56 and find its mark `def _env_skip` in `j2.py` | NFR-2, NFR-3, NFR-4, NFR-5 |
| AC-11 | the prompt and golden tests (`tests/engine/test_engine_fn_golden.py` and the files of `tests/engine/golden/`) | they run with no golden file changed | all pass | NFR-1 |
| AC-12 | the new test file | read | every run is made in a pytest temp folder with the `j2env` fixture; no network, no real run folder, no mail or chat service | NFR-6 |

Tests were not run while writing or refining this spec (a gate was running in another worktree). Which of AC-1 to AC-5 and AC-9 are red on b255deb1 is therefore expected, not seen; plan.md has the developer see it first.

## Where the fix can live

FR-1 to FR-5 and FR-8 to FR-13 can be met in `runenv.py` alone: every caller reaches the environment through `runenv.plan`, and a plan of None already means "no environment" at each of them (C-6).

FR-6 and FR-7 cannot. The receipt and the event are written only in `j2.py`, after an early return that a None plan takes, and `runenv.py` is never given the run folder (C-7). A clean record of the skip therefore needs a change to `j2.py`: patch P56. The one way to get a row with `runenv.py` alone is to let `install` report success without pip; that still makes an environment and runs `pip list`, and `j2.py:6381` then posts "Installed  in <folder> for W-1." with no name in it. This spec rejects that route (it breaks FR-2 and FR-8).

Chosen (architecture.md): `runenv.plan` returns None for a file that names no package, and `_env_install` in `j2.py` writes the row when the plan is None and the file is there.

## Assumptions

- A-1. "No install step" means no environment either. The owner's words were about the install; nothing needs an environment when nothing is installed.
- A-2. The skip row keeps the `type` `env_install` so the one reader (C-8) needs no change.
- A-3. `prototypes/j2/j2_runenv.py` has the same behaviour and is its owner's to fix, as D469 recorded for its own line.

## Questions

Open:

- Q-4 (owner of the numbers; a check before the merge, not a blocker). Are D472 and P56 still free at merge time? Seen on 2026-12-01 in the local refs, without a fetch: `fix/run-blockers` holds D470, D471, P54 and P55; no branch holds D472 or P56. Recommended: keep D472 and P56, run `git fetch origin` just before the merge and look again; if either is taken, take the next free number everywhere and say so in the commit body. Never use D470, D471 or P53 to P55.

Closed:

- Q-1 (owner, 2026-12-01): yes. The skip writes a receipt row and an event (FR-6, FR-7). It costs patch P56 and decision D472.
- Q-2 (owner, 2026-12-01): no change. The three lines stay bad lines (FR-10).
- Q-3 (owner, 2026-12-01): no chat line on a skip (FR-8).

## Change log

- 2026-12-01: first draft.
- 2026-12-01 solution-architect: Status set to Refined; D472 and P56 named in the header. The header no longer says `j2.py` is "never edited by hand": since P47 a patch is written in `vendor_j2.py` and the same lines are put into `j2.py` by hand (C-12).
- 2026-12-01 solution-architect: Q-1, Q-2 and Q-3 closed with the owner's answers; Q-4 kept open as a check before the merge, with what the local refs show today.
- 2026-12-01 solution-architect: C-10 says the J2 comparison test runs in this checkout. C-11 to C-14 added from the code: no edit may split an earlier one, how `j2.py` and `VENDORED.md` are changed, what the vendor tests fix, where `env_why` lives. All spec line numbers were read again against b255deb1 and none needed a correction.
- 2026-12-01 solution-architect: FR-6 tightened to exact keys, order and sentence, and `ok` is `true` (was "not false"), so a test can compare the row key by key. No longer "depends on Q-1".
- 2026-12-01 solution-architect: FR-7 tightened: "once per run" means once per run object, kept in `env_why` like a failed install; a follow-up run may write its own row. Said plainly because no memory of this kind survives a follow-up today.
- 2026-12-01 solution-architect: FR-8 tightened after Q-3: no chat message of any kind from the install step. AC-5 checks it. FR-10 names Q-2's three lines.
- 2026-12-01 solution-architect: NFR-3 rewritten: one P56 edit of its own plus an amendment of P42's text in place (C-11), the vendor tests' id list and mark, and what `vendor_j2.py --check` must show. The "if Q-1 is no" sentence is gone. NFR-4 says two marked differences, each once.
- 2026-12-01 solution-architect: the new tests move to their own file, `tests/engine/test_install_no_packages.py`, so the test commit can be staged by file name and the tests can exist, red, before the fix. The fixtures are imported from `test_engine_patches`.
- 2026-12-01 solution-architect: AC-1 names the one `envs/` folder to look for (the fixture's data folder is shared by the module, so "nothing under `envs/`" could not be tested). AC-2 also checks that no environment's python ran the test: with the fake pip the old code may install "nothing" cleanly and pass the old wording. AC-9 joins the list expected red before the fix. AC-10 covers NFR-3. AC-11 and AC-12 added so NFR-1 and NFR-6 each have a check.
