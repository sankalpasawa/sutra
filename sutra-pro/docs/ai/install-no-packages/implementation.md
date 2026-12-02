# Implementation: a requirements.txt that names no package starts no install
Task: install-no-packages | Branch: fix/install-no-packages | Decision: D474 | Patch: P57 | Date: 2026-12-01

Paths are under `sutra-pro/`. Nothing is pushed. No pull request. No beta install, no release.

## State

| step | state | note |
|---|---|---|
| T0 | done | red list seen on b255deb1, exactly the plan's column |
| C1 | done | made on b255deb1 (41dbf4ca), then rebased onto the new main: e4b96be3 |
| #241 check | merged | `gh pr view 241 --json state,mergedAt` gave `MERGED`, `2026-12-01T12:23:06Z`, so the branch was rebased before C2 |
| C2 | done | 5748bf55, on the rebased tree |
| C3 | done | 362f3ab3 |
| T4 | done, by the lead | not run by the developer (the merged case); run after the baseline was rebuilt from the new main. See "T4" at the end |

Base now: origin/main 50f5e292 (#241, D470, D471, P54, P55). D474 and P57 were checked free on it: no `## D474`, no `"P57"`, no `_env_skip` anywhere under `sutra-pro/` outside `docs/ai/`.

## Commits

| hash | subject |
|---|---|
| e4b96be3 | D474: a requirements.txt that names no package gets no environment and no install |
| 5748bf55 | D474: a skipped install leaves one env_install receipt row and event (P57) |
| 362f3ab3 | D474: tests for a requirements.txt that names no package (P57) |
| 5375df96 | D474: the spec, design, plan and implementation notes for a requirements.txt that names no package |
| the commit after 5375df96 | D474: the review's fix-up (R1-2 to R1-5), with review.md and ticket-R1-1.md |

Author and committer of all five are the repository's configured identity (it is not written here: AGENTS.md "Names and paths"). No trailer.

The developer left `docs/ai/install-no-packages/` untracked, because plan.md names no commit for it. The owner then asked for the docs as one commit (5375df96).

## T0: the new tests, red first

File: `tests/engine/test_install_no_packages.py` (14 tests). Command: `scripts/py -m pytest tests/engine/test_install_no_packages.py`, on b255deb1 with no code change: `10 failed, 4 passed`.

| test | AC | b255deb1 | decisive line |
|---|---|---|---|
| `..._starts_no_install[zero-bytes]` | AC-1 | red | `{'venv': 1} != {'venv': 0}`, `{'pip install': 1} != {'pip install': 0}`, `{'sandbox': 1} != {'sandbox': 0}` |
| `..._starts_no_install[blank-lines]` | AC-1 | red | `{'venv': 2} != {'venv': 1}` (and pip install, sandbox) |
| `..._starts_no_install[spaces-and-a-tab]` | AC-1 | red | `{'venv': 3} != {'venv': 2}` (and pip install, sandbox) |
| `..._starts_no_install[one-comment]` | AC-1 | red | `{'venv': 4} != {'venv': 3}` (and pip install, sandbox) |
| `..._starts_no_install[indented-comments-crlf]` | AC-1 | red | `{'venv': 5} != {'venv': 4}` (and pip install, sandbox) |
| `test_d474_the_test_rerun_uses_the_commands_own_python` | AC-2 | red | `AssertionError: no environment's python ran the test`: a `run` entry for `test_s.py` from `.../data/envs/bd52bba4e76c89ea40b7a185/bin/python` |
| `test_d474_the_real_run_is_not_held_back` | AC-3 | red | `AssertionError: ['real_run_setup', 'its packages are not installed yet']`, `'failed' == 'done'` |
| `test_d474_the_skip_leaves_one_receipt_row_and_one_event` | AC-4 | red | `At index 6 diff: 'stdout' != 'evidence'`, `Left contains 8 more items` |
| `test_d474_the_skip_posts_no_chat_message` | AC-5 | red | `assert not ['Installed  in .../data/envs/5474c197c3dbc8bf794a97c1 for W-1.']` |
| `test_d474_an_environment_cached_for_such_a_file_is_not_used` | AC-9 | red | `AssertionError: the cached environment's python was not used`: a `run` entry from `.../data/envs/13fab2c3cab9624cd0ebf686/bin/python` |
| `test_d474_a_file_of_only_bad_lines_is_still_refused` (3 cases) | AC-6 | green | as planned |
| `test_d474_a_package_line_with_comments_around_it_installs_as_before` | AC-7 | green | as planned |

AC-2, which the architect thought might be green with the fake pip, is red: its third assertion (no environment's python ran the test) is the one that fails. No test was "green at T0" against the plan.

Each comments-only test uses its own comment text, so no test finds an environment another test's old-code run left in the module's shared data folder; each is red for its own reason.

After C1 (on b255deb1, and again on the rebased tree): `1 failed, 13 passed`; the one red is `test_d474_the_skip_leaves_one_receipt_row_and_one_event` with `assert 0 == 1` (`len([])`: no row yet). After C2: `14 passed`.

## C1 (e4b96be3)

| file | change |
|---|---|
| `sutra_app/engine/runenv.py` | `plan`: two lines after the `packages(...)` call, `if not good and not bad:      # D474: ...` and `return None`, before the cache lookup. Docstring: "two marked places", D474's sentence, and the `plan(folder)` line |
| `tests/engine/test_engine_patches.py` | `P42_D474` (the two source lines, byte for byte); the J2 comparison test asserts each marked text once and compares after both are taken out |
| `docs/DECISIONS.md` | `## D474 — ...` (Sources, Decided, Why, Rejected, Known limits, Diagram) |
| `docs/diagram/decisions.json` | the D474 entry |

Rebase onto 50f5e292: two conflicts, both in files of this task and both "two appends at the same place": `docs/DECISIONS.md` and `docs/diagram/decisions.json`. Resolved by keeping both, D470 and D471 first, D474 after them. No judgment call. `runenv.py` and `test_engine_patches.py` merged cleanly.

Tests on the rebased tree, after C1:

| command | result |
|---|---|
| `scripts/py -m pytest tests/engine/test_install_no_packages.py` | 1 failed (AC-4, expected), 13 passed |
| `scripts/py -m pytest tests/engine/test_engine_patches.py tests/engine/test_sandbox_runtime.py tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py` | 689 passed |
| `scripts/py -m pytest tests/engine/test_engine_vendor.py -k test_d452_the_real_run_texts_promise_no_question_and_no_dry_run` | 1 passed |

## C2 (5748bf55)

| file | change |
|---|---|
| `scripts/vendor_j2.py` | the `Edit.patch` comment says "P57"; P42's `_env_install` text amended in place (docstring, and a None plan calls `self._env_skip(w, cwd)      # P57 (D474)` and returns `""`); one new `Edit("P57", "j2.py", ...)` at the end of `J2_EDITS` that adds `_env_skip` before `def _real_run_pending`; `PATCH_NOTES["P42"]` amended, `PATCH_NOTES["P57"]` added |
| `sutra_app/engine/j2.py` | the same lines: `_env_skip` before `_real_run_pending`, and the lines in `_env_install` |
| `sutra_app/engine/VENDORED.md` | the P57 row, P42's note, the shifted line ranges, `,P57` and the hash in the `j2.py` file row |
| `tests/engine/test_engine_vendor.py` | the id test's name and docstring, `range(1, 58)`, the mark `"P57": ("j2.py", "def _env_skip")` |

The stop conditions of the plan did not fire:

| check | result |
|---|---|
| the repository's patch table equals what the script derives, before the change | yes: the `diff` of the two `## Patches`..`## Files` blocks printed nothing (on b255deb1 and on 50f5e292). More: the whole `VENDORED.md` was byte-equal to the derived one (`cmp`) |
| the P57 anchor `def _real_run_pending` is accepted | yes: `vendor_j2.py --dest <temp>` ended `527 files written`, exit 0 |

Proofs:

| proof | result |
|---|---|
| derived `j2.py` before against after (`j2_derived.diff`) | the new method (20 added lines before `_real_run_pending`), and the lines in `_env_install`. `diff` prints three hunks, not two: the docstring lines and the `if` lines of `_env_install` are separated by the unchanged `p = j2_runenv.plan(cwd)` |
| the lines put into `j2.py` equal the derived lines (`derived.txt` against `applied.txt`) | the `diff` printed nothing; 31 lines each |
| the repository's patch table equals the derived one, after | the `diff` printed nothing |

`vendor_j2.py --check`, before and after (`--source` an extraction of the pin ee659fb5):

| | before (b255deb1) | before (50f5e292) | after C2 |
|---|---|---|---|
| last lines | `vendor_j2 --check: 527 files, 25 problem(s)`, `exit 1` | the same | the same |
| `differs:` | `artifacts/types.json`, `conditions/prd.json`, `j2.py`, `j2_artifacts.py`, `templates/prd/builder.md`, `templates/prd/generic.json`, `templates/prd/intake.md` (7) | the same | the same |
| `not in the J2 snapshot:` | 18 files: `conditions/agent_{hld,lld,prd}.json` and five files in each of `templates/agent_{hld,lld,prd}/` | the same | the same |

`diff check_before.txt check_after.txt` printed nothing: no new problem. `VENDORED.md` is not in the list, before or after.

Tests after C2:

| command | result |
|---|---|
| `scripts/py -m pytest tests/engine/test_install_no_packages.py` | 14 passed |
| `... -k test_d474_the_skip_leaves_one_receipt_row_and_one_event` | 1 passed |
| `scripts/py -m pytest tests/engine/test_engine_vendor.py` | 3 failed, 45 passed, 1 skipped. The three are in main's baseline list: `test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`. The id test and the mark test pass |
| `scripts/py -m pytest tests/engine/test_engine_patches.py` | 594 passed |
| `scripts/py -m pytest tests/engine/test_engine_fn_golden.py tests/library/test_lib_records.py` | 7 failed, 138 passed. All seven names are in main's baseline list (2 golden, 5 records); their errors are `StopIteration` and token counts in the golden event file, and none names `env_install`, `requirements` or `_env_skip`. No golden file was changed |

These failures were NOT compared with a baseline of the new main: none exists yet (see T4).

## C3 (362f3ab3)

The test file as written in T0, unchanged since. `scripts/py -m pytest tests/engine/test_install_no_packages.py`: 14 passed. `scripts/py -m pytest tests/test_ownership.py`: passed.

## Deviations from the plan

| # | plan | done | why |
|---|---|---|---|
| 1 | `VENDORED.md`, `j2.py` row, last column: "the output of `shasum -a 256 sutra_app/engine/j2.py`" | the hash the script derives (`1176072240c6...`), so the whole file is the script's | The plan assumed the recorded hash is the file's. It is not, on main: the column holds the derived hash (b255deb1: `afb452c5...` recorded, `aae3cf10...` on disk; 50f5e292: `909217bb...` recorded, `9d06ecaa...` on disk), and that mismatch IS the baseline failure `test_every_recorded_vendored_hash_matches_the_file` (`AssertionError: sutra_app/engine/j2.py`). The file's own hash (`7c913d9b...`) would have made `--check` name `VENDORED.md` as a new problem, against the plan's own "no new problem", and would have changed or cured a baseline failure. The test still fails on the same file, with new hash values. **Needs the lead's yes or no**; the other choice is that one cell |
| 2 | `scripts/py -m pytest tests/engine/test_engine_patches.py -k "p42 or p47 or p48 or d469"` | run twice on C1 (b255deb1), then replaced by the whole file | See "Incident" below |
| 3 | the scratch folders by `mktemp -d` | fixed folders in the session's scratch folder | shell variables do not last between commands here |
| 4 | the P57 edit "after the last P52 edit" | at the end of `J2_EDITS`, after #241's last P54 edit | the rebase: P54's edits now end the list |
| 5 | `j2_derived.diff` "two hunks only" | three hunks printed | two places as planned; see the proofs table |
| 6 | the id list: "53, 54 and 55 added to the numbers left out" | only `range(1, 58)`; 53 was already left out | on the new main P54 and P55 exist |
| 7 | T4 | not run | the #241 rule |

## Incident: the plan's `-k` command ran the real pip and made `~/.j2`

The command of deviation 2 selects tests so that the module fixture `j2ft` is set up after `j2env`. `fresh_j2` removes every `J2_` variable when it starts, so for the rest of the module `J2_RUN_PYTHON` and `J2_DATA_DIR` were gone: the `j2env` tests that followed used the machine's own Python and the default data folder. Seen:

- two failures, only in that selection: `test_p48_a_built_environment_runs_the_absolute_target` (`ERROR: Could not find a version that satisfies the requirement pulsedep==1.2.0 (from versions: none)`) and `test_p42_the_sandbox_opens_the_network_for_the_install_step_only` (`TypeError`). Both pass alone and in the whole file;
- the real pip asked the package index for the made-up name `pulsedep` (two runs of the command);
- `~/.j2/envs` was made (born at the first run). It is empty. I did not remove it: it is outside the repository.

This is the order of the selection, not this change: neither test's file has a comments-only `requirements.txt`. That it also happens on b255deb1 without this change is reasoned from the fixtures, not seen. The command was not run again; the whole file passes in the gate's order, and `~/.j2/envs` was not touched by any later run (same modification time).

## Not verified

- The whole gate (T4), the comparison by name and by error text, the JavaScript and desktop steps.
- Any failure against a baseline of 50f5e292.
- The beta app, a live run, the browser tests. Nothing was installed or released.
- Whether the plan's `-k` selection fails the same way on an unchanged tree.

## Follow-ups

- The lead: rebuild the baseline names from 50f5e292, then run T4 on 362f3ab3.
- The lead: yes or no on deviation 1.
- The owner: `~/.j2/envs` (empty) may be removed.
- `tests/engine/test_engine_patches.py`: a selection that sets up `j2ft` after `j2env` loses the fake interpreter. Not fixed here (no drive-by fixes).
- J2's own `j2_runenv.py` keeps the old behaviour (D474 "Known limits").

## T4: the full gate (run by the lead, after this report)

The sections above were written before T4. Their "not verified" lines about the gate and the new-main baseline are answered here.

| run | tree | result |
|---|---|---|
| baseline | origin/main 50f5e292, a clean detached worktree | 30 failed, 14442 passed, 389 skipped, 0 errors |
| T4 | this branch at 362f3ab3 | 30 failed, 14456 passed, 389 skipped, 0 errors |

Both ran `scripts/gate.sh` under `caffeinate -i`, one after the other, with no other test run beside them.

- The 30 failing names are the same in both runs, and the same as on b255deb1.
- The 14 more passes are the 14 new tests.
- The error text is the same after temp paths are made equal, except in two baseline failures. `test_every_recorded_vendored_hash_matches_the_file` shows other hash values, because `j2.py` changed. The vendored file-list test prints a cut-off set in another order; the assertion is the same.
- The gate's JavaScript and desktop steps did not run in either: pytest is red at baseline and the script stops there.

Decisions by the owner after T4:

- Deviation 1 is accepted: the `j2.py` row of `VENDORED.md` keeps the script-derived hash.
- The empty `~/.j2/envs` was removed.

Still not verified here: whether the plan's `-k` selection reaches the real pip on an unchanged tree (given to the review), and the desktop tests.

## Renumbered after the rebase onto dabed0ef

Why: while this branch waited, another change (named documents, the library shelf) merged to main as D472 and P56. A number names one change, so this one took the next free ones.

| | before | now |
|---|---|---|
| decision | D472 | D473 |
| patch | P56 | P57 |

Main's D472 and P56 are untouched. In `tests/engine/test_engine_vendor.py` the id list is now `range(1, 58)`, the test is named `..._p1_to_p57_...`, and both marks are there (`P56`: `def _output_passed`, main's; `P57`: `def _env_skip`).

The branch was rebased onto origin/main dabed0ef, with no history rewrite beyond that: by the owner's choice the messages of the first five commits still say D472 and P56. Every file, and every section above, says D473 and P57; the commit table above therefore shows the subjects with the new numbers beside the hashes from before the rebase. The rebased commits:

| before | now | subject as it is in git |
|---|---|---|
| e4b96be3 | 49e2985e | D472: a requirements.txt that names no package gets no environment and no install |
| 5748bf55 | 85503b68 | D472: a skipped install leaves one env_install receipt row and event (P56) |
| 362f3ab3 | 10df5a90 | D472: tests for a requirements.txt that names no package (P56) |
| 5375df96 | 072c12dc | D472: the spec, design, plan and implementation notes for a requirements.txt that names no package |
| 54859351 | 0f4c0d7c | D472: review fix-up: plan() names its None, the no-process test spies on every process start, the plan warns off the -k selection (R1-2 to R1-5) |
| | the commit after 0f4c0d7c | D473 (P57): the renumbering, this section |

Conflicts in the rebase, all "two appends at the same place", resolved by keeping both, main's first: `docs/DECISIONS.md`, `docs/diagram/decisions.json`, `PATCH_NOTES` in `scripts/vendor_j2.py`, the id test's docstring and the marks in `tests/engine/test_engine_vendor.py`, and `sutra_app/engine/VENDORED.md` (main's line ranges were taken there, and the file was then written again by the script). `j2.py`, `runenv.py` and `test_engine_patches.py` merged cleanly; the 31 changed lines of `j2.py` are the same as before the rebase.

What differs from the sections above, besides the numbers:

- The P57 edit is now the last entry of `OTHER_EDITS` in `scripts/vendor_j2.py`, after main's last P56 edit, not at the end of `J2_EDITS` (main's P56 edits of `j2.py` are in `OTHER_EDITS`).
- `VENDORED.md` is again byte-equal to what the script derives from the pin ee659fb5. The `j2.py` row holds the derived hash `dc6763bac8bd...` (the file's own is `13e0a2690ef2...`), as accepted in deviation 1; P57's row is `j2.py:6513-6533`.
- The derived `j2.py` of this branch differs from the derived `j2.py` of main by the same 31 lines as the repository's `j2.py` differs from main's (`diff` of the two lists printed nothing).

No test was run for the renumbering by the developer: another gate was running on the machine. The lead runs them.

### Renumbered again after the rebase onto 1acf0e2b

Why: main then gave D473 to another change as well (the project word picker is removed). This decision took the next free number; the patch keeps P57, which is still free.

| | first | after dabed0ef | now |
|---|---|---|---|
| decision | D472 | D473 | D474 |
| patch | P56 | P57 | P57 |

Main's D472, D473 and P56 are untouched. Every file, and every section above this "Renumbered" part, now says D474 and P57; where the part above says "D473" for this change, read D474. Commit messages are as they were written (no history rewrite beyond the rebase), so they say D472/P56 or D473. The rebased commits:

| before | now | subject as it is in git |
|---|---|---|
| 49e2985e | 9ebe69c6 | D472: a requirements.txt that names no package gets no environment and no install |
| 85503b68 | 394bd855 | D472: a skipped install leaves one env_install receipt row and event (P56) |
| 10df5a90 | 5402523f | D472: tests for a requirements.txt that names no package (P56) |
| 072c12dc | d3334a2b | D472: the spec, design, plan and implementation notes for a requirements.txt that names no package |
| 0f4c0d7c | a237c3dc | D472: review fix-up: plan() names its None, the no-process test spies on every process start, the plan warns off the -k selection (R1-2 to R1-5) |
| 1261202e | 3b641012 | D473 (P57): renumbered from D472 (P56), which main gave to another change; rebased onto it |
| de7e9cf3 | 5e2a1b4d | D473: review.md names no login (AGENTS.md, Names and paths) |
| | the commit after 5e2a1b4d | D474 (P57): the second renumbering, this part |

Conflicts in this rebase: `docs/DECISIONS.md` and `docs/diagram/decisions.json`, twice each (in 9ebe69c6 and in 3b641012), both times "two appends at the same place", resolved by keeping both, main's D473 first. Main's two commits touch no vendored file, so `vendor_j2.py`, `j2.py` and `VENDORED.md` merged cleanly.

- `VENDORED.md` is byte-equal to what the script derives from the pin ee659fb5. The `j2.py` row holds the derived hash `6e0318b37f0b...` (the file's own is `e09435f84869...`); P57's row is still `j2.py:6513-6533`.
- The derived `j2.py` of this branch differs from the derived `j2.py` of main by the same 31 lines as the repository's `j2.py` differs from main's.
- `vendor_j2.py --check`: 30 problems on the branch and 30 on a copy of main 1acf0e2b, the same list.

No test was run for this renumbering by the developer: another gate was running on the machine. The lead runs them.
