Note: after this review the change was renumbered D472 → D474 and P56 → P57 (other changes took D472, D473 and P56 on main).

# Review: a requirements.txt that names no package starts no install
Task: install-no-packages | Branch: fix/install-no-packages | Decision: D472 | Patch: P56

## Round 1  (2026-12-01, commit 5375df96, base origin/main 50f5e292)

Verdict: Approved with notes

No blocker. The change does what the spec asks, the vendored lines equal what the script derives, and no process is started for a package-less file. Two should-fix items are about the test file's fixture order and a command in plan.md, neither introduced by the code change. Paths are under `sutra-pro/`.

One thing the lead must know first: the safety prefix given for the `-k` selection (`PIP_INDEX_URL=http://127.0.0.1:9/ ...`) does not protect anything, so I did not run that selection on either tree. See Focus 3.

### Findings

| ID | Severity | File:line | Finding | Evidence | Smallest fix |
|---|---|---|---|---|---|
| R1-1 | should-fix (follow-up; predates this branch) | `tests/engine/test_engine_patches.py:60-62` (`fresh_j2`), `:1307-1314` (`j2ft`), `:4412-4427` (`j2env`) | A module fixture that is set up after `j2env` removes `J2_RUN_PYTHON` and `J2_DATA_DIR` for the rest of the module, because `fresh_j2` deletes every `J2_` variable when it starts. Every later `j2env` test that installs then uses the machine's own Python, `~/.j2/envs` and the real pip against pypi.org. The selection `-k "p42 or p47 or p48 or d469"` has this order; the whole file does not. | Focus 3: the setup plan of the selection is `j2env`, then `j2ft`, then two installing `j2env` tests, identical on main and on the branch; a no-install script on main shows both variables gone and `plan()` pointing at `~/.j2/envs` with a real Python 3.11.17. | Keep the two values on the module in `j2env` (for example `mod.p42_env = {...}`) and set them again per test with `monkeypatch.setenv` in a small function-scoped fixture that the `j2env` tests use (`env_run` already serves most of them; `test_d469_...` and AC-9 use `j2env` alone). A one-word alternative, `def j2env(tmp_path_factory, j2ft)`, fixes this selection only, not one that sets up `j2` or `j2hp` late, and would make `test_install_no_packages.py` import `j2ft` too. |
| R1-2 | should-fix | `docs/ai/install-no-packages/plan.md:90`, `:140` | The committed plan still gives the command that started the real pip, with no warning beside it. `implementation.md:137-145` describes the incident, but a reader who follows plan.md runs it again. | `grep -n 'p42 or p47' docs/ai/install-no-packages/*.md` gives plan.md:90 and plan.md:140 (and implementation.md:130, the deviation row). plan.md has no line with "Incident", "real pip" or `~/.j2`. | Add one line under each of the two code blocks: the selection must not be run (it reaches the real pip, see implementation.md "Incident"); the whole file was run instead. |
| R1-3 | note | `docs/ai/install-no-packages/implementation.md:19-29` | The notes were written before the fourth commit and now contradict the tree: the commit table lists three commits, line 27 says "all three", and line 29 says `docs/ai/install-no-packages/` is left untracked. It is committed in 5375df96. | `git log --name-only 50f5e292..HEAD` shows 5375df96 holding the four files of `docs/ai/install-no-packages/`. | Add the 5375df96 row and drop the "left untracked" sentence. |
| R1-4 | note | `sutra_app/engine/runenv.py:125` | The docstring of `plan` itself still begins "None when the built folder has no requirements.txt." and does not mention the new None. The module docstring (lines 5-8, 17-19) is correct. | Read at HEAD. The line cannot change without a third difference from J2's file, which `test_p42_runenv_is_j2s_module_below_its_docstring` would refuse. | Leave it until J2's own file takes the fix; nothing to do now. |
| R1-5 | note | `tests/engine/test_install_no_packages.py:33-34`, `:50` | AC-1 proves "no process" through the fake interpreter's and the fake sandbox's log. That catches a venv, a pip or a sandbox command started through `J2_RUN_PYTHON` or `J2_SANDBOX_CMD`, which is every way the current code can start one, but it would not see a process started with another program. The other tests assert on return values and receipts. | Read of the test file; `p42_log` reads only `fake.log`. My own spy on `subprocess.Popen` (Focus 2) closed the gap for this commit. | Optional: in AC-1, also spy on `subprocess.Popen` and assert that no argument list holds `-m venv` or `-m pip`. |

Counts: 0 blocker, 2 should-fix, 3 note.

### Focus 1: the vendored change, derived against applied

What I did. I read `scripts/vendor_j2.py` first: `--check` only calls `compare()`, which reads files (`:5570-5581`, `:5614-5619`); without `--check` it writes into `--dest` (`:5584-5591`). I extracted the pinned J2 snapshot into the scratchpad with `git archive ee659fb54aec75bf7f5139516791aee20a0474fa prototypes/j2 | tar -x --strip-components=2 -C <scratch>/src` (54 entries), then ran each tree's own script into its own fresh scratch folder:

    (sutra-b4)       scripts/py scripts/vendor_j2.py --source <scratch>/src --commit ee659fb5... --dest <scratch>/d_b4
    (sutra-baseline) scripts/py scripts/vendor_j2.py --source <scratch>/src --commit ee659fb5... --dest <scratch>/d_main

Both ended "527 files written", exit 0.

| check | command | result |
|---|---|---|
| The derived `j2.py` of the branch differs from the derived `j2.py` of main only by P56 | `diff d_main/.../j2.py d_b4/.../j2.py` | 31 changed lines in three hunks: `6397a6398,6417` (the new `_env_skip`, 20 lines), `6438,6440c6458,6460` (three docstring lines of `_env_install`), `6442c6462,6465` (the `if not p:` lines). |
| The repository's `j2.py` differs from main's only by the same lines | `diff sutra-baseline/.../j2.py sutra-b4/.../j2.py` | Three hunks at `6543a6544,6563`, `6584,6586c6604,6606`, `6588c6608,6611`; 27 lines added, 4 removed. |
| Applied equals derived | `diff <(grep '^[<>]' derived.diff) <(grep '^[<>]' applied.diff)` | No output: the 31 changed lines are the same text. |
| The C2 diff of `j2.py` holds P56 only | the two rows above, and `git log 50f5e292..HEAD -- sutra_app/engine/j2.py` | Only 5748bf55 touches `j2.py`. The older difference between the repository file and the derived file (203 changed lines) is the same line for line on main and on the branch (`diff` of the two difference lists printed nothing), so C2 added nothing to it. |
| `VENDORED.md` equals what the script writes | `cmp sutra_app/engine/VENDORED.md d_b4/sutra_app/engine/VENDORED.md` | Byte-equal on the branch, and byte-equal on main against main's script. So the P56 row, the amended P42 note, every shifted range and the file row are the script's. |
| P56 row and ranges | read from `VENDORED.md` | P56: `j2.py:6398-6418`, which is `_env_skip` up to `def _real_run_pending` in the derived file (6398 and 6418 there). P42's range holding `_env_install` is `j2.py:6423-6484`. These are the script's line numbers; in the repository file the same code is at 6544-6564 and 6599, the offset main already has. |
| Id list and mark in `test_engine_vendor.py` | read, and `scripts/py -m pytest tests/engine/test_engine_vendor.py` | `range(1, 57)` without 6, 13, 20, 32, 36-40, 44, 45, 53, and the mark `"P56": ("j2.py", "def _env_skip")`. The id test and the mark test pass. P53 is not used anywhere in added code; the three mentions in added lines are sentences in spec.md and plan.md saying it is not used. |
| `--check`, branch against main | `scripts/py scripts/vendor_j2.py --source <scratch>/src --commit ee659fb5... --check` in each tree | Both: `vendor_j2 --check: 527 files, 25 problem(s)`, exit 1. `diff check_b4.txt check_main.txt` printed nothing. The list is 7 `differs:` (`artifacts/types.json`, `conditions/prd.json`, `j2.py`, `j2_artifacts.py`, `templates/prd/builder.md`, `templates/prd/generic.json`, `templates/prd/intake.md`) and 18 `not in the J2 snapshot:` (`conditions/agent_{hld,lld,prd}.json` and five files in each of `templates/agent_{hld,lld,prd}/`). `VENDORED.md` is not in it. The developer's claim holds. |

The accepted deviation, the `j2.py` row's hash: it is recorded accurately. The row holds `1176072240c6f153...`, which is the sha256 of the derived file (`shasum -a 256 d_b4/.../j2.py`). The repository file's own hash is `7c913d9b8aecfb8d...`. On main the row holds `909217bb8a2b70f9...` (derived) while the file on disk is `9d06ecaaf86244a2...`. All four values match what `implementation.md` deviation 1 states. `test_every_recorded_vendored_hash_matches_the_file` therefore fails here as it does on main.

### Focus 2: a package-less file starts no process

By reading. The guard is `runenv.py:138-139`, after `packages()` and before `env_dir` is computed, the cache record is read or `interpreter()` is called. For such a file `plan` therefore touches nothing but the file itself. Every caller on this tree (the spec's old line numbers have moved; these are the ones at HEAD):

| function | caller | file:line at HEAD | on a None plan |
|---|---|---|---|
| `runenv.plan` | `real_run` | `j2.py:1000` | `env_missing(None)` is `""` (`:767`); `if env:` at `:1005` is skipped, so the command is run as planned, with no `env` key in the result. |
| `runenv.plan` | `sandbox_rerun` | `j2.py:1140` | Same check at `:1141`; `run_command(argv, None)` returns the command unchanged (`:761`); `(env or {}).get("reads")` at `:1150` is safe. |
| `runenv.plan` | `J2Run._run_env`, used by `_env_stops_real_run` (`:6584`, called at `:6686`) | `j2.py:6574` | Returns `(None, "")` at `:6575-6576`; the import check at `:6587-6593` still runs; `if env:` at `:6594` guards the only dereference. |
| `runenv.plan` | `J2Run._env_install` | `j2.py:6607` | `_env_skip`, then `return ""` (`:6608-6610`); `install` at `:6613` is not reached. |
| `runenv.plan` | `_run_tools`, for `bad_lines` | `j2.py:12151` | `bad_lines(None)` is `""` (`runenv.py:159`). |
| `runenv.plan` | the module's command line | `runenv.py:286` | Prints `null`. |
| `runenv.install` | `J2Run._env_install` only | `j2.py:6613` | Reached only with a plan that is not None, so never with an empty package list. No other caller in `sutra_app/` or `desktop/`. |
| `runenv.install` | two tests, plans made by hand | `tests/engine/test_sandbox_runtime.py:333`, `tests/engine/test_engine_patches.py:4913` | Both plans name a package. |
| `runenv.packages` | `plan`, and the new `_env_skip` | `runenv.py:137`, `j2.py:6555` | Pure text. |
| `_env_install` | `_run_tools`, twice | `j2.py:12121` (reused files), `:12155` (after a build) | `""`, so the checks go on. |
| `_env_skip` | `_env_install` only | `j2.py:6609` | Opens the file, hashes it, appends one row, emits one event. No process, no folder. |

No caller dereferences the plan without a None check, and no path reaches `install` except through `_env_install`. `runenv.install` itself is identical on main and on the branch (`diff` of the function printed nothing), so D469 and the one-package path are untouched.

By test, on the branch:

- `scripts/py -m pytest tests/engine/test_install_no_packages.py`: 14 passed. AC-1 asserts the fake log's `venv`, `pip install`, `sandbox` and `run` counts are unchanged and that `envs/<24 of the sha256>` does not exist, for five package-less files, with the sandbox on.
- My own scratch test (in the scratchpad, not in the repository) wrapped `subprocess.Popen.__init__` and ran the workflow turn (with a test rerun) and then `_real_run_next`, for `""`, `"\n \t\n"` and `"# only a comment\r\n"`, each with the sandbox off and on: 9 passed. The processes seen per case were exactly four: `git config user.name` (`j2.py:695`, not part of this change), the test rerun, the import lookup of `missing_imports`, and the real run. None was `-m venv`, `-m pip` or the fake interpreter; the data folder had no `envs/` folder at all; `receipts.jsonl` held exactly one `env_install` row. The same file run against main fails its six package-less cases (the real-run receipt has an `env` key), so the spy does tell old from new.
- Failing-first: a copy of the new test file, run in `sutra-baseline/sutra-pro` from the scratchpad, gives `10 failed, 4 passed`; the ten are AC-1 (five cases), AC-2, AC-3, AC-4, AC-5 and AC-9, the four green ones AC-6 (three cases) and AC-7. This matches `implementation.md` T0.

| point | result |
|---|---|
| Cached environment (FR-9) | The guard returns before the record is read, so a ready environment for such a hash is never returned. AC-9 builds one and checks that its python did not run the test and that the folder is still there. Passes; red on main. |
| Test rerun against real run | Both covered: AC-2 (rerun), AC-3 (real run under the fake sandbox), and my spy run for both with the sandbox off and on. |
| A file with a bad line only (FR-10) | `packages()` is unchanged, and the guard needs "no bad line". AC-6 covers `-r other.txt`, `-e .` and `--index-url ...`. The owner's three lines are not in the committed tests; my scratch test ran them (a comment after a byte-order mark, `name==1.0#x`, a tab before `#`): all three are refused to the builder with the "refused: requirements.txt may only name packages" sentence, with no pip, no venv and no skip row. |
| A file with one package (FR-11, FR-12, D469) | AC-7 passes; `test_engine_patches.py` whole file: 594 passed, which includes the P42, P47, P48 and D469 tests. |
| Receipt row (FR-6) | `j2.py:6559-6561` writes `type`, `workflow`, `requirements_sha256`, `packages`, `ok`, `exit`, `evidence`, `t`, `by` in that order, with `ok` true and `exit` null. AC-4 compares the key list in order and every value but `t`, and the event `("code", "W-1: requirements.txt names no package: nothing was installed")`. |
| Once per run object (FR-7) | `env_why[digest]` is set before the row is written (`:6557`) and checked first (`:6555`); `env_why` is made in `__init__` (`:4108`). AC-4 calls `_env_install` twice more and still finds one row and one event. The skip's hash can never meet the failed-install uses of `env_why` (`:6577`, `:6611`), which are reached only with a plan. |
| No chat line (FR-8) | `_env_skip` has no `post`. AC-5 passes. |
| The one reader of the row | `sutra_app/library/records.py:353` keeps it by `type` as open JSON; AC-4 checks `_p_receipt` gives `run_file.object`. |

### Focus 3: the real-pip incident

I did not run the `-k` selection on either tree. The instruction was to run it only if the `PIP_` variables can be confirmed to reach the child process, and they cannot. Three separate reasons, each from the code:

1. `_env_install` passes `env=llm.run_env()` (`j2.py:6613-6614`), and `run_env` copies only `RUN_PASS_NAMES` (`llm.py:259-260`, `:267-271`): PATH, HOME, USER, LOGNAME, SHELL, TZ, TERM, LANG, LC_ALL, LC_CTYPE, TMPDIR and the Windows start-up names. No `PIP_` name is in it.
2. The pip command holds `--isolated` (`runenv.py:183`), which makes pip ignore environment variables and user configuration.
3. It also holds `--index-url https://pypi.org/simple` on the command line (`runenv.py:183-184`), which wins over `PIP_INDEX_URL` in any case.

So with the prefix a real pip would still have asked pypi.org for `pulsedep`. The answer below is therefore from reading and from two runs that execute no test and no install; it is marked as such.

Does main start the real pip too? Yes, by the same mechanism, and nothing in this branch is involved:

- The setup order of the selection, without running anything (`scripts/py -m pytest tests/engine/test_engine_patches.py -k "p42 or p47 or p48 or d469" --setup-plan -o addopts="" -p no:cacheprovider`, in each tree): `SETUP M j2env`, then `test_p42_packages_install_...`, then `SETUP M j2ft` before the first `test_p48_...`, then, with both fixtures still up, `test_p48_a_built_environment_runs_the_absolute_target` and `test_p42_the_sandbox_opens_the_network_for_the_install_step_only`. The two plans are identical on main and on the branch (`diff` printed nothing). Those two tests are the two failures the developer saw.
- The mechanism, executed on main with no install (a script in the scratchpad, run in `sutra-baseline/sutra-pro`, that enters `fresh_j2` as `j2env` does, then again as `j2ft` does, then only calls `runenv.plan` on a scratch folder holding `pulsedep==1.2.0`). Output:

      after j2env-like setup : J2_RUN_PYTHON set: True | data_dir under scratch: True
      after j2ft-like setup  : J2_RUN_PYTHON set: False | J2_DATA_DIR set: False
      plan dir: ~/.j2/envs | ready: False | problem: ''
      base interpreter is a real python: True | version: 3.11.17

  A plan that is not ready and has no problem is exactly what `_env_install` hands to `install` (`j2.py:6611-6613` on the branch; the same condition on main), which makes `~/.j2/envs/<hash>` with the real Python and starts the real pip with pypi.org as its index.
- The code on that path is the same on both trees: the first 4,870 lines of `tests/engine/test_engine_patches.py` (all fixtures and all selected tests), `llm.py`, and `runenv.install` are identical (`diff` and `cmp` printed nothing). The branch's two new lines in `plan` do not apply to a file that names a package.

What is not seen: the connection attempt itself on main. It was not provoked, on purpose.

The whole file in its normal order does not have the problem. Its setup plan is `j2` (first test), `j2ft`, `j2hp`, then `j2env` last (the first `j2env` test is at `:4482`, after the first use of each other module fixture), so nothing removes the fake interpreter afterwards. `tests/engine/test_install_no_packages.py` sets up `j2env` only. I ran both files: 594 passed and 14 passed, and `~/.j2` was unchanged by each. Any other selection, or a rerun of last failures, that sets up `j2`, `j2ft` or `j2hp` after `j2env` has the same fault. The gate runs plain `pytest` with `-q` only (`scripts/gate.sh:7`, `pyproject.toml:65`), with no reordering or parallel plugin configured, so the gate is not exposed. The smallest fix is in R1-1.

State of `~/.j2`: an empty folder with no `envs` before my first run, after each test run, and at the end (`ls -la ~/.j2`: only `.` and `..`, modified Dec 1 18:56). Nothing was created, so nothing was removed.

### Also checked

| item | result |
|---|---|
| D472 in `docs/DECISIONS.md` | One `## D472` heading at `:3382`, after D470 (`:3357`) and D471 (`:3372`). Its text matches the code: the guard in `plan` before the cache lookup, `_env_skip`, the nine keys, `env_why`, no chat line, the known limits. |
| D472 in `docs/diagram/decisions.json` | Valid JSON, one entry, the last three ids are D470, D471, D472, no duplicate id. Label and band equal the "Diagram:" line of the decision. |
| P53 | Not used. |
| The J2-comparison allowance (`tests/engine/test_engine_patches.py:4876-4892`) | As narrow as it can be: each marked text must occur exactly once in `runenv.py`, the D472 text is the two whole lines with their indentation and line ends, and after the two are taken out the rest must equal J2's file byte for byte. It hides no other difference. `prototypes/j2/j2_runenv.py` is in this worktree, so the test ran and passed (no skip in the 594). |
| Commits | Four commits; author and committer are the repository's configured identity on all four (not written here: AGENTS.md "Names and paths"); every body is empty, so no trailer. No login, email or home path in any added line (`git diff 50f5e292..HEAD` searched). |
| Files | 13 files, all of the task: e4b96be3 four (`DECISIONS.md`, `decisions.json`, `runenv.py`, `test_engine_patches.py`), 5748bf55 four (`vendor_j2.py`, `VENDORED.md`, `j2.py`, `test_engine_vendor.py`), 362f3ab3 one (the new test file), 5375df96 the four documents. No stray file; the worktree is clean. |
| Drive-by edits | None. The `vendor_j2.py` comment change from "P55" to "P56" (`:74`) belongs to the patch. |
| Gate logs (spot check) | `main_baseline.txt` and `b4_gate.names` hold 30 names each and are the same set (`diff` of the sorted lists printed nothing); three are `test_engine_vendor` tests. `b4_desktop.log` ends with pass 134, fail 0, skipped 1. |

### Spec coverage

| Requirement | Covered by | Status |
|---|---|---|
| FR-1, FR-2, FR-5 | `runenv.py:138-139`; AC-1; reviewer's spy run | met |
| FR-3, FR-4 | unchanged None paths at `j2.py:1000`, `:1140`, `:6574`; AC-2, AC-3 | met |
| FR-6, FR-7 | `_env_skip` `j2.py:6544-6562`; AC-4 | met |
| FR-8 | no `post` in `_env_skip`; AC-5 | met |
| FR-9 | guard before the cache lookup; AC-9 | met |
| FR-10 | `packages()` unchanged; AC-6; the owner's three lines checked by the reviewer's scratch test only | met (those three lines have no committed test) |
| FR-11, FR-12, FR-13 | `install` identical to main; AC-7; the whole `test_engine_patches.py` | met |
| NFR-1 | no prompt text in the diff; golden failures are main's own (gate logs) | met, from the logs |
| NFR-2 | D472 in both files | met |
| NFR-3 | Focus 1 | met |
| NFR-4 | the comparison test, two marked places | met |
| NFR-5 | search of added lines | met |
| NFR-6 | the new test file uses `j2env`, `tmp_path` only | met |

### Tests run

| command (in `sutra-b4/sutra-pro` unless said) | result |
|---|---|
| `scripts/py -m pytest tests/engine/test_install_no_packages.py` | 14 passed |
| `scripts/py -m pytest tests/engine/test_engine_vendor.py` | 3 failed, 45 passed, 1 skipped; the three (`test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`) are in main's baseline list |
| `scripts/py -m pytest tests/engine/test_engine_patches.py` | 594 passed |
| reviewer's spy test, from the scratchpad, on the branch | 9 passed |
| the same spy test in `sutra-baseline/sutra-pro` | 6 failed (the package-less cases), 3 passed |
| a copy of `test_install_no_packages.py`, from the scratchpad, in `sutra-baseline/sutra-pro` | 10 failed, 4 passed |
| `vendor_j2.py --check`, both trees | 25 problems each, identical lists |
| the `-k "p42 or p47 or p48 or d469"` selection | not run on either tree; `--setup-plan` only |

Scratch runs outside the `tests/` folder were given `SUTRA_DOCUMENTS_DIR` in the scratchpad, since `tests/conftest.py` does not apply there. Both worktrees were clean afterwards (`git status --short` printed nothing).

### Not verified

- That a real pip on main actually contacts the network under the `-k` selection: not provoked, because the given safety prefix cannot stop it. The conclusion rests on the identical setup plan, the executed fixture mechanism and identical code.
- The full gate, the prompt and golden tests, `tests/test_diagram_decisions.py`, `tests/test_ownership.py` and the desktop tests were not run by me; I read their logs only.
- The beta app, a live run, and a real `pip` with a package-less file were not tried.
- Whether D472 and P56 are still free on the remote at merge time (spec Q-4): no fetch was made.
- J2's own `prototypes/j2/j2_runenv.py` keeps the old behaviour; out of scope and not checked beyond the comparison test.

### Earlier findings

None: this is the first round.
