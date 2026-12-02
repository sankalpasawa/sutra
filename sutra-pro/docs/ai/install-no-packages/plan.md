# Plan: a requirements.txt that names no package starts no install
Branch: fix/install-no-packages (already cut from origin/main at b255deb1; do not switch)

Inputs: spec.md (Refined), architecture.md. Commands run from `sutra-pro/`. Line numbers are of b255deb1 and were read in the file, not taken from the spec.

## Rules for every step

| rule | detail |
|---|---|
| three commits | C1, C2, C3 below. T0 and T4 make no commit |
| message | starts `D472:`, one plain sentence, as `rtk git log --oneline -15` shows for D466 to D469 |
| author | the identity the launching agent names for this task, passed on the command line (`git -c user.name=... -c user.email=... commit`). It is not written in this file (AGENTS.md "Names and paths") |
| trailers | none: no Co-Authored-By, no other trailer |
| staging | `git add <each file named in the step>`; never `git add -A` or `git add .` |
| never | push, open a pull request, install the beta, release, switch or create a branch |
| stay out | `prototypes/j2`, `~/.sutra-pro`, `~/.sutra-pro-beta`, any run folder, anything outside `sutra-pro/` |
| git | plain `git status`, `git log` and `git diff` are blocked by a hook here: use `rtk git ...` or put `RTK_SKIP=1` in front |
| tests | run no pytest while another pytest runs on this Mac (a baseline gate runs in another checkout; parallel runs gave false failures). Wait for it, or ask |
| test files | edit them with the editor tool only, never with `sed -i` or a script |
| names and paths | no person's name, login or home path in any file; write `~` (`tests/test_ownership.py`) |

## How failing-first is shown

The owner asked for the tests as the third commit. The repository asks for a test that fails before each fix. Both hold this way:

1. T0 writes the new test file first and runs it on the unchanged code. The red list is saved.
2. The file stays in the folder, untracked, while C1 and C2 are made. After each, the same command is run and the list of red tests gets shorter.
3. C3 commits the file, all green.

The three saved outputs (before, after C1, after C2) go into `implementation.md`. This is the proof; the commit order alone does not show it.

One reordering is needed, and it is the smallest one. The owner's shape put the allowance in the J2 comparison test into commit 2. It must be in C1: `runenv.py` changes in C1, `prototypes/j2/j2_runenv.py` is in this checkout, so `test_p42_runenv_is_j2s_module_below_its_docstring` would be red on C1 without it. For the same reason the two edits to `tests/engine/test_engine_vendor.py` are in C2, with the patch they describe. With these, no commit is redder than its parent. Three commits are enough; a fourth is not needed.

Expected colours of the new tests (not run in the design stage; T0 sees them):

| test (in `tests/engine/test_install_no_packages.py`) | AC | b255deb1 | after C1 | after C2 |
|---|---|---|---|---|
| `test_d472_a_file_that_names_no_package_starts_no_install` (5 cases) | AC-1 | red | green | green |
| `test_d472_the_test_rerun_uses_the_commands_own_python` | AC-2 | red | green | green |
| `test_d472_the_real_run_is_not_held_back` | AC-3 | red | green | green |
| `test_d472_the_skip_leaves_one_receipt_row_and_one_event` | AC-4 | red | red | green |
| `test_d472_the_skip_posts_no_chat_message` | AC-5 | red | green | green |
| `test_d472_a_file_of_only_bad_lines_is_still_refused` (3 cases) | AC-6 | green | green | green |
| `test_d472_a_package_line_with_comments_around_it_installs_as_before` | AC-7 | green | green | green |
| `test_d472_an_environment_cached_for_such_a_file_is_not_used` | AC-9 | red | green | green |

## Steps

| step | goal | Impact | Effort |
|---|---|---|---|
| T0 | scratch folder, baseline of the vendor script, the new tests seen red | proof only | ~150 test lines, 45 min |
| C1 | `runenv.py`: no package, no plan; D472 recorded | high: fixes the install, the test rerun and the real run | ~6 code lines, ~25 record lines, 30 min |
| C2 | `j2.py`: the skip row and event (P56) | medium: the record | ~25 code lines, the records, 1.5 h |
| C3 | the tests | proof | 10 min |
| T4 | the whole gate against the baseline of main; `implementation.md` | n/a | 30 min + about 23 min of gate |

- [x] T0: Prepare, and see the new tests fail (no commit)
  - Files: `tests/engine/test_install_no_packages.py` (new, stays untracked until C3)
  - Change:
    1. `git fetch origin` is not run here (no network step is needed before the merge check in T4). Confirm the branch and base: `rtk git status`, `rtk git log --oneline -1` shows b255deb1.
    2. Scratch folder outside the repository and an extraction of the pin:
       ```
       W=$(mktemp -d); J2SRC=$(mktemp -d); BEFORE=$(mktemp -d); AFTER=$(mktemp -d)
       PIN=ee659fb54aec75bf7f5139516791aee20a0474fa
       (cd .. && RTK_SKIP=1 git archive $PIN prototypes/j2) | tar -x --strip-components=2 -C "$J2SRC"
       ```
    3. The vendor script's baseline, before `vendor_j2.py` is touched. Both commands write nothing into the repository (`--check` only compares, vendor_j2.py:5065-5070; `--dest` names a temp folder):
       ```
       scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --check > "$W/check_before.txt"; echo "exit $?" >> "$W/check_before.txt"
       scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --dest "$BEFORE"
       ```
       Expected: the first ends `exit 1`, with `differs:` lines and a last line `vendor_j2 --check: 527 files, N problem(s)` (it already fails on main, docs/DECISIONS.md:3253; N was not measured in the design stage). The second ends `vendor_j2: 527 files written ...`. Writing into an empty `--dest` was read in the code (vendor_j2.py:5035-5042), not tried: if it stops, report it and do not work around it.
    4. Write the new test file. It imports `j2env`, `env_run`, `p42_builder`, `p42_receipts`, `p42_system`, `FT`, `P42_GOOD`, `p42_posix` from `test_engine_patches` (as `tests/engine/test_agent_docs.py:19` imports `fresh_j2`; add `# noqa: F401` for the two fixtures). One test per row of the table above, each built like `test_p42_packages_install_without_a_question_and_a_cached_one_is_reused` (tests/engine/test_engine_patches.py:4298): `made(...)`, `p42_builder(run, files)`, `run._turn_workflow_agent({"wid": "W-1"})`. Details the spec fixes: AC-1 looks for the folder `envs/<first 24 characters of the file's sha256>` under `J2_DATA_DIR`; AC-2 uses a test file that needs no package; AC-4 compares `list(row)` with FR-6's nine keys in order and calls `_env_install` twice more; AC-9 writes a made-up `j2-env.json` and environment python for the hash, then calls `j2env.sandbox_rerun`. Mark with `p42_posix` every test that needs the fake interpreter.
  - Tests: `scripts/py -m pytest tests/engine/test_install_no_packages.py > "$W/red_before.txt" 2>&1`
  - Done when: `red_before.txt` shows the b255deb1 column of the table above. If a test expected red is green, the test does not show the bug: tighten it until it is red for the right reason, or, if the old code really behaves well there, say so in `implementation.md` and keep the test as a guard. If a test expected green is red, stop and report.
  - Covers: NFR-6 (AC-12); the proof for FR-1 to FR-9

- [x] C1: `plan` gives no environment for a file that names no package; D472 is recorded
  - Files and edit points:
    - `sutra_app/engine/runenv.py:135-136`: between the `packages(...)` call and the `env_dir` line, one `if` that returns None when there is no package and no bad line. The `if` line ends with a comment that starts `# D472:`. These two lines are the whole code change; they come before the cache lookup at :139-146 (FR-9).
    - `sutra_app/engine/runenv.py:5-7`: the docstring says two marked places (D469, and D472: `plan()` gives None for a `requirements.txt` that names no package) and that the test allows those two.
    - `sutra_app/engine/runenv.py:16-17`: the `plan(folder)` line says "None without a requirements.txt, or with one that names no package".
    - `tests/engine/test_engine_patches.py:4692-4704`: a second constant `P42_D472`, copied byte for byte from the two new source lines; the test asserts each of the two marked texts is there once and compares J2's code with ours after both are taken out. Its docstring and the comment at :4704 say "two".
    - `docs/DECISIONS.md`: append after D469 (ends at :3355) `## D472 — A requirements.txt that names no package starts no install; the skip leaves one receipt row (P56)` with Sources (the beta run named in spec.md "Problem", spec.md, the owner's answers of 2026-12-01), Decided (architecture.md "Approach" and "Data model" in two or three sentences), Why, Rejected (architecture.md "Alternatives considered"), Known limits (J2's `j2_runenv.py` keeps the behaviour; the three lines of Q-2 stay refused; a follow-up run may write the row again), Diagram (label "no packages, no install (P56)", pill on band:DEPARTMENT RUNTIME).
    - `docs/diagram/decisions.json`: after the D469 entry (ends at :2256), `{"id": "D472", "label": "no packages, no install (P56)", "anchor": "band:DEPARTMENT RUNTIME"}`.
  - Why D472 is in this commit: `runenv.py` cites it from here on, as D469's commit (32ee28b6) carried its own decision. The entry names P56, which arrives one commit later on the same branch.
  - Tests red then green: AC-1, AC-2, AC-3, AC-5, AC-9 of the new file. Still green: the J2 comparison test, the P42, P47, P48 and D469 tests, the docstring test, the decision and ownership tests.
    ```
    scripts/py -m pytest tests/engine/test_install_no_packages.py > "$W/after_c1.txt" 2>&1
    # Whole file only. Never select these tests with -k (p42, p47, p48, d469): that order sets up `j2ft` after `j2env`,
    # loses the fake interpreter and starts the real pip against the package index (review.md R1-1, ticket-R1-1.md).
    scripts/py -m pytest tests/engine/test_engine_patches.py
    scripts/py -m pytest tests/engine/test_engine_vendor.py -k test_d452_the_real_run_texts_promise_no_question_and_no_dry_run
    scripts/py -m pytest tests/engine/test_sandbox_runtime.py tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py
    ```
  - Done when: `after_c1.txt` shows only `test_d472_the_skip_leaves_one_receipt_row_and_one_event` red, and the other three commands pass
  - Commit: `git add sutra_app/engine/runenv.py tests/engine/test_engine_patches.py docs/DECISIONS.md docs/diagram/decisions.json`
    message: `D472: a requirements.txt that names no package gets no environment and no install`
  - Covers: FR-1, FR-2, FR-3, FR-4, FR-5, FR-8, FR-9, FR-10, FR-11, FR-12, FR-13, NFR-2, NFR-4, NFR-5

- [x] C2: The skipped install leaves one `env_install` row and event (P56)
  - Files and edit points, in this order:
    1. `scripts/vendor_j2.py`:
       - :74, the comment on `Edit.patch`: "P1" .. "P56".
       - :3374-3376, P42's `_env_install` docstring inside the P42 edit: "nothing to install" also lists a `requirements.txt` that names no package (P56: one row says so).
       - :3377-3379, P42's text amended in place: after `p = j2_runenv.plan(cwd)`, a None plan calls `self._env_skip(w, cwd)` and returns `""`; the other three early returns stay. The added line carries the comment `# P56 (D472)`. This is an amendment in place because no edit may split P42's (spec C-11).
       - after the last P52 edit (ends at :4503, before the `)` at :4504): one `Edit("P56", "j2.py", old, new)`. `old` is the line `    def _real_run_pending(self):` with its newline. `new` is the method `_env_skip(self, w, cwd)` (architecture.md "Interfaces"), a blank line, then that same line. The anchor occurs once in J2's file at the pin and nowhere in `vendor_j2.py`, so no other edit holds it. The method's docstring starts `P56 (D472):`.
       - :4753, `PATCH_NOTES["P42"]`: append `; amended in D472 (P56): a requirements.txt that names no package has no plan, and _env_install calls _env_skip`.
       - after :4773, `PATCH_NOTES["P56"]`: `(D472; no model prompt changes)`, then what it does in one or two sentences, the row's keys, that its `_env_install` lines amend P42 in place, and that the guard itself is in Sutra's `engine/runenv.py`.
    2. Derive, into a temp folder:
       ```
       scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --dest "$AFTER"
       diff "$BEFORE/sutra_app/engine/j2.py" "$AFTER/sutra_app/engine/j2.py" > "$W/j2_derived.diff"
       ```
       Exit 2 with `vendor_j2: j2.py: P.. expects its anchor ...` or `... after all edits ...` is a mistake in step 1: fix it there. `j2_derived.diff` must show two hunks only: the new method, and the lines in `_env_install`.
    3. `sutra_app/engine/j2.py`, by hand, the same lines (spec C-12): the new method before `def _real_run_pending` (:6327); the docstring at :6367-6369 and the lines at :6370-6372 in `_env_install`. Then prove it is the same text:
       ```
       grep '^[<>]' "$W/j2_derived.diff" > "$W/derived.txt"
       RTK_SKIP=1 git show HEAD:sutra-pro/sutra_app/engine/j2.py | diff - sutra_app/engine/j2.py | grep '^[<>]' > "$W/applied.txt"
       diff "$W/derived.txt" "$W/applied.txt"
       ```
       The last command prints nothing.
    4. `sutra_app/engine/VENDORED.md`, by hand:
       - First check that the repository's patch table is what the script derived before this change: `diff <(sed -n '/^## Patches/,/^## Files/p' "$BEFORE/sutra_app/engine/VENDORED.md") <(sed -n '/^## Patches/,/^## Files/p' sutra_app/engine/VENDORED.md)` prints nothing. If it prints anything, stop and report: the rows cannot be copied over (this was not checked in the design stage).
       - Replace the lines from `## Patches` to `## Files` (:7-52) with the same lines of `$AFTER/sutra_app/engine/VENDORED.md`. This brings the P56 row, P42's amended note and the shifted `j2.py` line ranges of later patches. Run the same `diff` with `$AFTER` in place of `$BEFORE`: it prints nothing.
       - In the `j2.py` file row (:57): add `,P56` at the end of the patch list, and put the output of `shasum -a 256 sutra_app/engine/j2.py` in the last column. The J2 sha256 column does not change. No other file row changes.
    5. `tests/engine/test_engine_vendor.py`:
       - :169-188: the test's name and docstring say P1 to P56, without P53 to P55 as well (another branch's, not on this base), and what P56 is.
       - :191: `range(1, 57)`, with 53, 54 and 55 added to the numbers left out.
       - :198: add the mark `"P56": ("j2.py", "def _env_skip")`.
  - What `--check` must show now:
    ```
    scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --check > "$W/check_after.txt"; echo "exit $?" >> "$W/check_after.txt"
    diff "$W/check_before.txt" "$W/check_after.txt"
    ```
    No new problem: the `diff` prints nothing (the same files are named, the same count, `exit 1`; `j2.py` and `VENDORED.md` are expected in the list both times, because main's direct edits are still there). A new problem: `exit 2`, or a file named that was not named before, or a higher count.
  - Tests red then green: AC-4 of the new file. Still green: everything C1 left green; the vendor tests.
    ```
    scripts/py -m pytest tests/engine/test_install_no_packages.py > "$W/after_c2.txt" 2>&1
    scripts/py -m pytest tests/engine/test_install_no_packages.py -k test_d472_the_skip_leaves_one_receipt_row_and_one_event
    scripts/py -m pytest tests/engine/test_engine_vendor.py
    # Whole file only. Never select these tests with -k (p42, p47, p48, d469): that order sets up `j2ft` after `j2env`,
    # loses the fake interpreter and starts the real pip against the package index (review.md R1-1, ticket-R1-1.md).
    scripts/py -m pytest tests/engine/test_engine_patches.py
    scripts/py -m pytest tests/engine/test_engine_fn_golden.py tests/library/test_lib_records.py
    ```
  - Done when: `after_c2.txt` is all green, the four other commands pass, and the two `diff` proofs above print nothing
  - Commit: `git add scripts/vendor_j2.py sutra_app/engine/j2.py sutra_app/engine/VENDORED.md tests/engine/test_engine_vendor.py`
    message: `D472: a skipped install leaves one env_install receipt row and event (P56)`
  - Covers: FR-6, FR-7, FR-8, NFR-1, NFR-3

- [x] C3: The tests
  - Files: `tests/engine/test_install_no_packages.py` (written in T0; changed since only if T0 or a later step said why)
  - Change: none to code. Read the file once more against AC-1 to AC-7, AC-9 and AC-12.
  - Tests: `scripts/py -m pytest tests/engine/test_install_no_packages.py` and `scripts/py -m pytest tests/test_ownership.py`
  - Done when: both pass; `rtk git status` shows nothing left but this file before the commit, and a clean tree after it
  - Commit: `git add tests/engine/test_install_no_packages.py`
    message: `D472: tests for a requirements.txt that names no package (P56)`
  - Covers: AC-1 to AC-7, AC-9, AC-12 (NFR-6)

- [ ] T4: The whole gate, compared with main's baseline; hand-over (no commit)
  - Files: `docs/ai/install-no-packages/implementation.md` (new, the developer's own record; left uncommitted unless the owner asks)
  - Change: none to code.
    1. Make sure no other pytest runs on this Mac. Then, in the foreground (AGENTS.md "Tests": the SIGINT test fails in a shell background job), about 23 minutes:
       ```
       caffeinate -i scripts/gate.sh > "$W/gate_after.log" 2>&1; echo "exit $?" >> "$W/gate_after.log"
       ```
    2. Compare with `~/Downloads/sutra-run-blockers-logs/main_baseline.txt` (main at b255deb1; 30 failures expected there) by failing test name and by error text, not by count alone:
       ```
       grep -E '^(FAILED|ERROR) ' "$W/gate_after.log" | sed 's/ - .*//' | sort > "$W/after.names"
       ```
       Make the same list from the baseline file and `diff` the two. Pass: no name is in ours that is not in the baseline, and for each shared name the error text is the same kind. A name only in the baseline is fine if this change explains it; say which. The gate will end non-zero because main does; that alone is not a failure of this change.
    3. Goldens: no file under `tests/engine/golden/` changes (`rtk git status` shows none). No golden names `env_install` or `requirements.txt`, and no prompt changed, so nothing is re-recorded. If `tests/engine/test_engine_fn_golden.py` fails, that is a new problem to report, not a reason to re-record.
    4. Q-4, before any merge (the owner's step, written here so it is not lost): after `git fetch origin`, `grep -n "^## D47" docs/DECISIONS.md` and `grep -n '"P5[3-9]"' scripts/vendor_j2.py` on `origin/main` must not show D472 or P56 from another change.
    5. Write `implementation.md`: the three red and green outputs of the new tests, the two `diff` proofs of C2, `check_before.txt` against `check_after.txt`, the gate comparison, every deviation from this plan, and what was not verified (no beta install, no live run, no browser tests, nothing pushed).
  - Done when: the comparison shows no new failing name, or each new one is named in `implementation.md` with its cause
  - Covers: AC-8, AC-10, AC-11; NFR-1, NFR-5

## Risks

| risk | what to do |
|---|---|
| The P56 anchor is not accepted by the script | C2 step 2 fails with exit 2 and names it; choose another line of J2's own text that no edit holds, and say so in `implementation.md` |
| The repository's patch table is not the script's | C2 step 4 stops before any edit to `VENDORED.md`; report it |
| A new test is green before the fix (most likely AC-2, with the fake pip) | T0 handles it; never ship a test that cannot fail |
| `fix/run-blockers` lands first | the id list at `tests/engine/test_engine_vendor.py:191`, the `VENDORED.md` ranges and the `j2.py` hash conflict; redo C2 steps 2 to 4 on the merged tree |
| A parallel pytest gives false failures | run tests only when no other pytest runs |
| `_env_skip` is 35 lines above `_env_install`, not beside it | accepted: it is the nearest place no P42 edit holds |

Rollback: `git revert` C3, C2 and C1, newest first. Nothing on disk needs undoing; a skip row already written stays valid open JSON.
