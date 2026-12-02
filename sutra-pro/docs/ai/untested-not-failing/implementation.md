# Implementation: a check that did not run is not a failed build
Task: untested-not-failing (bug B3) | Branch: fix/untested-not-failing | Decision: D477 | Patch: P59 | Date: 2026-12-02

Paths are under `sutra-pro/`. Base: `fix/audit-input-cut` at 8d470591 (pull request #244, not merged). Nothing is pushed. No pull request. No fetch, no rebase, no beta install, no release. `D477` and `P59` are D477 and P59 in the files code reads; they are working numbers until the lead confirms them.

## State

| step | state | note |
|---|---|---|
| the owner's nine conditions | done | written into spec.md, architecture.md and plan.md before any code; see "Before T0" |
| T0 | done | baselines, goldens before, the new tests seen red (34 failed, 5 passed), the fail-fast vendor run |
| C1 | done | 01507b01 |
| C2 | done | 7f4d3c79 |
| C3 | done | 2728315f |
| T3 | done | goldens after, the two tickets, this file |
| C4 | done | the commit after 38407efd; see "C4" |
| T4 | done, by the lead | on 38407efd, before C4: the base's 57 names, 39 more passes |

## Commits

| hash | subject |
|---|---|
| 01507b01 | D477: a check that did not run keeps its cause in the audit and is labelled by it (P59) |
| 7f4d3c79 | D477: a check the machine stopped is not sent to Adaptation, is no repeat failure and ends the run with it named (P59) |
| 2728315f | D477: tests for a check that did not run (P59) |
| 38407efd | D477: the analysis, spec, design, plan, implementation notes and two follow-up tickets for a check that did not run (P59) (by the lead) |
| 325bb1db | D477: a failed install with a sign of a network problem is the machine's, not a bad pin; real pip text in the tests (P59) |
| the commit after 325bb1db | D477: review round 1: a blocked item the machine stopped does not hold a real run back, a truer reason for a bad pin, more tests (P59), with review.md |

Author and committer of each are the identity the lead named for this task, passed on the command line. No trailer. `docs/ai/untested-not-failing/` was committed by the lead in 38407efd.

## Before T0: the owner's conditions in the documents

spec.md, architecture.md and plan.md were changed first: producer row 1c-pin and the cause code `env_bad_pin`, scenario S-2c, FR-29 (`bad_pin`), FR-30 (no playbook), FR-31 (the email), AC-27, AC-28, AC-29, a "Known limits" section, Q-9 and Q-10 marked accepted, components 24 to 26, decisions D-8 and D-9, plan T0 step 8 (fail fast), the P42 amendment in `_env_install`, own edits O21 and O22, three test rows, and change-log lines.

## T0

- Scratch folder (outside the repo): J2 at the pinned commit ee659fb, a derived tree `before`, `check_before.txt`: `vendor_j2 --check: 527 files, 30 problem(s)`, exit 1 (the base's state: 7 `differs:` lines, j2.py among them; `VENDORED.md` equal to the derived one).
- Baselines on the unchanged tree, one pytest process at a time:

| command (`scripts/py -m pytest ...`) | result |
|---|---|
| `tests/engine/test_engine_patches.py` | 594 passed |
| `tests/engine/test_run_blockers.py tests/engine/test_install_no_packages.py tests/engine/test_engine_fn_registry.py tests/engine/test_sandbox_runtime.py` | 584 passed |
| `tests/engine/test_engine_vendor.py` | 3 failed, 45 passed, 1 skipped |
| `tests/library/test_lib_records.py tests/orchestrator/test_step_words.py tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py` | 5 failed, 214 passed |

  The 8 failing names are all in `~/Downloads/sutra-run-blockers-logs/main_baseline_ff2ff094.txt`: `test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`; `test_every_json_file_of_a_mock_run_is_accepted_in_strict_mode`, `test_artifact_data_is_checked_by_shape_for_any_type`, `test_a_document_of_a_type_that_is_not_one_of_the_first_three_is_accepted_everywhere`, `test_chain_rows_name_requirement_component_section_and_atoms`, `test_the_open_files_are_bounded_json_of_the_right_outer_shape`.
- Goldens before: `scripts/py -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py` into `~/Downloads/sutra-run-blockers-logs/b3_goldens_before.log`: `5 failed, 52 passed, 3 skipped`, exit 1.
- The new file `tests/engine/test_untested_not_failing.py` (39 cases from 24 test functions) on the unchanged code, `~/Downloads/sutra-run-blockers-logs/b3_red.log`: `34 failed, 5 passed`. The 5 green are the guards (AC-9, AC-10, AC-11 in three cases, AC-15, AC-16), as planned.

### Fail fast (the owner's condition 1)

After the red run and before any new code, the texts of P42, P30, P28, P29, P46 and P55 were amended in place in `scripts/vendor_j2.py`. Then:

| command | result |
|---|---|
| `scripts/py scripts/vendor_j2.py --source <j2src> --commit ee659fb... --dest <failfast>` | exit 0, `527 files written`. No later edit held an amended text; no edit stopped applying |
| the same with `--check` | `527 files, 31 problem(s)`, exit 1. The one new line against `check_before.txt` is `differs: sutra_app/engine/VENDORED.md`, expected at that moment (the repo's files were not yet updated) |
| derived j2.py | parses; 56 changed lines against `before` |
| `scripts/py -m pytest tests/engine/test_engine_patches.py` (whole, no `-k`) | 594 passed |

No stop was needed. The amendments that belong to C2 were then taken out again for the C1 commit and put back in C2 (the same text; `WHOLE same` below proves the end state).

## C1 (01507b01)

- `scripts/vendor_j2.py`: P42 amended (`sandbox_rerun`'s environment result names `not_run`; `_env_install` sets `bad_pin`), P30 amended (`_run_item_check` results name their cause; the gate writes `mech["not_run"][row id]` and the note "Code could not run this item's check"), 16 own P59 edits after the last P58 edit (`NOT_RUN`, `NOT_RUN_BUILD`, `NOT_RUN_MACHINE`, `PIP_NO_SUCH_PIN`, `not_run`, `unchecked`, `workable(audit, machine=True)`, `check_summary`, `still`, `gap_kind`, `gap_list`, `_item_status`, `_gap_rows` twice, `sandbox_rerun` twice, `_rerun_cause`, `_not_run`, `_unchecked`, `_folder_condition`, `_turn_audit`), `PATCH_NOTES["P59"]` and the "amended in D477 (P59)" words on P30 and P42.
- `sutra_app/engine/j2.py`: the derived difference applied; `sutra_app/engine/VENDORED.md` copied from the derived tree.
- `sutra_app/engine/fnodes/registry.py`: `workable_problems` writes the two line forms through `j2.not_run`.
- `tests/engine/test_engine_vendor.py`: the patch table test's name, docstring and range (to P59), and P59's mark `def not_run(`.
- `docs/DECISIONS.md` D477 and `docs/diagram/decisions.json`.

Proofs: derived (`before` to `after_c1`) and applied (HEAD to working tree) changed lines of j2.py are equal, 173 lines; `--check` output equal to `check_before.txt` (30 problems, exit 1).

| command | result |
|---|---|
| the new file, `~/Downloads/sutra-run-blockers-logs/b3_after_c1.log` | 14 failed, 25 passed (the 14 are the flow cases of C2, and the three pin cases, which assert the signature too) |
| patches | 594 passed |
| engine group | 584 passed |
| vendor | 3 failed, 45 passed, 1 skipped: the base's 3 names, the same error text |
| records group | 5 failed, 214 passed: the base's 5 names, the same error text |

## C2 (7f4d3c79)

- `scripts/vendor_j2.py`: P28 (`failure_signature`), P29 (`same`), P46 (`_real_run_next`), P30 (`"Done:"` branch) and P55 (two places) amended in place; 6 own P59 edits (the machine-only ending in `_identity_audit`, the hand-off's "Not workable yet", Adaptation's `fails`, `_learn`, the playbook guard, the milestone email); notes.
- `sutra_app/engine/j2.py` and `VENDORED.md` as in C1.

Proofs: derived (`after_c1` to `after_c2`) and applied changed lines equal, 46 lines; the whole patch (`before` to `after_c2` against 8d470591 to the working tree) equal; `--check` output equal to `check_before.txt`.

| command | result |
|---|---|
| the new file, `~/Downloads/sutra-run-blockers-logs/b3_after_c2.log` | 39 passed |
| patches | 594 passed |
| engine group | 584 passed |
| vendor | 3 failed, 45 passed, 1 skipped: the base's names and text |
| records group | 5 failed, 214 passed: the base's names and text |

## C3 (2728315f)

`tests/engine/test_untested_not_failing.py`, after `scripts/py -m pytest tests/test_ownership.py`: 1 passed.

## How the owner's conditions were met in code

- A pin that does not exist (condition 3): `PIP_NO_SUCH_PIN = ("No matching distribution", "ResolutionImpossible")`, one constant in j2.py. `_env_install` reads `res["stdout"]` and `res["stderr"]` of a failed install once and writes `"bad_pin": true` into that `env_install` receipt. `_rerun_cause` reads the field and gives the new cause code `env_bad_pin` (build class, "check could not run because its requirements.txt pins a package or version that does not exist or cannot be installed with the others"). Every other failed install: `env_install_failed` (machine), or `env_install_stopped` without an exit code. `runenv.py` is not changed. Tests: each marker (build, in Adaptation's findings) and neither (machine), with `plan` and `install` both patched: no pip, no network.
- No playbook (condition 2): `_goal_done`, `if self.memory and not self.docset and not self._unchecked():`. Test `test_no_playbook_from_a_run_with_unchecked_items`.
- The email (condition 2): `_milestone`, after `j2_send.milestone(...)`: subject gets " with open items", body gets "Done with open items: <n> could not be checked on this computer." (a count, no item text). Test `test_the_milestone_email_says_done_with_open_items`, mock recorder only (`J2_SEND_MODE=mock`, `j2_send.SENT`).
- Known limits and tickets (conditions 4, 5), the two old-audit changes (condition 6): in D477's record; `ticket-sandbox-cannot-start.md`, `ticket-page-conditions-no-browser.md`.

## Goldens (condition 8)

After: the same command into `~/Downloads/sutra-run-blockers-logs/b3_goldens_after.log`: `5 failed, 52 passed, 3 skipped`, exit 1. The same 5 failing names as before. The 32 `E` lines of both logs are equal once temp folder numbers, times and object addresses are masked. No file under `tests/engine/golden/` is in the diff against 8d470591; none under `sutra_app/ui/`, `sutra_app/library/` or `tests/engine/legacy/` either.

What it settles: `template_library` passes before and after, so P59 changes no prompt of that scenario. `prd` and `design_docs` fail before and after with the same error text, so P59 adds no difference that the assertion shows; see "Not verified".

## Requirements (condition 9)

Now: 30 functional (FR-1 to FR-31; FR-24 merged into FR-22), 7 non-functional (NFR-1 to NFR-8; NFR-4 removed), 29 acceptance criteria.

| since the first draft | what | by |
|---|---|---|
| removed | NFR-4 (a library change); the option table A, B, C for the carrier; the library tests | stage 3 |
| merged | FR-24 into FR-22 (one line form from `workable()`); producers 6 and 7 into one site (`_run_item_check`) | stage 3 |
| added | AC-26 (a run of several stages); AC-17 (b); Q-9, Q-10 | stage 3 |
| added | FR-29 and AC-27 (`bad_pin`, `env_bad_pin`); FR-30 and AC-28 (no playbook); FR-31 and AC-29 (the email); "Known limits"; the two tickets; the fail-fast step | the owner's conditions |

## Deviations

1. The derived difference was applied to the repo's j2.py with `diff -u` and `patch`, not by hand. The changed-line proofs are the plan's.
2. AC-19 (restart): the test uses `rehydrate`, as `test_p46_a_follow_up...` does. The plan's `restore` helper is the old chain planner's.
3. The machine-only ending requires at least one held line (`held` not empty). Without it the plan's condition would also be true for an audit with nothing open.
4. AC-29: `_milestone` sends no email for a folder output, so the test uses a website run with `no_browser`.
5. The plan's rule "the new test never calls `_env_install`" is narrowed: the three pin cases call it with `plan` and `install` patched (the classification lives there).
6. `env_bad_pin` is a new cause code. `env_bad_lines`' sentence would be untrue for a line that parses.
7. Three faults in the new test's own helpers were corrected with the Edit tool before the test was committed, none loosening what is asserted about the engine: `stage_kind` is a read-only property; `_write_summary` needs `calls_used`; `limit()` now returns the "Still not right" list only. One assertion in the email test assumed every receipt row has a `type`; it now asserts exactly one `deed-send-record` row, mode mock, sent true.
8. `b3_after_c1.log` was made before correction 7's last assertion change; its counts stand (that case was red in C1 for the flow, not for the assertion).

## Not verified

- The whole gate (T4) and `scripts/live_smoke.py`: not run, by the rules.
- `prd` and `design_docs` goldens fail on the base already. Equal error text shows no new first difference; a difference after the first one would not show. No golden scenario has a check that did not run, by reading, not by a green test.
- A live run with a real pip: no install ran in any test. The fixed texts are pip 24.0's dry-run output; the owner ran pip 26.2.2 for a version that does not exist, a misspelled name, a version conflict, no network ("Retrying ... NewConnectionError") and an index answering 403 or 503: all match the markers except 403 and 503 (review R1-3, a known limit with a ticket).
- A real restart of the app, a real email, a real browser-less computer: made-up runs only.
- An older engine reading a new audit (it ignores `not_run`): by reading only.
- `~/.j2`: empty before the first run and after the last one.

## C4: a network problem is the machine's; real pip text in the tests

Why: the owner checked pip 26.2.2. Without a network pip prints "Retrying ... connection broken by 'NewConnectionError(...)'" and then the same "No matching distribution found", so C1's rule labelled a network failure `env_bad_pin` (build).

- Rule (`_env_install`, once, stored in the receipt field as before): `bad_pin` only when the failed install's output holds a marker of `PIP_NO_SUCH_PIN` and none of `PIP_NETWORK = ("connection broken by", "Could not fetch URL", "ProxyError", "SSLError")`. Everything else: `env_install_failed` (machine).
- `env_bad_pin`'s reason: "its requirements.txt names a package or version that does not exist" (`NOT_RUN`, spec, architecture, plan, D477, the test's `BAD_PIN`). Review round 1 put "or cannot be installed with the others" back (R1-2).
- Vendoring: the text changed inside P42's amended edit and P59's first edit in `scripts/vendor_j2.py`; derived difference applied to j2.py (12 changed lines, equal to the derived ones; the whole patch equal against 8d470591); `VENDORED.md` from the derived tree; `--check` output equal to `check_before.txt` (30 problems, exit 1).
- The machine-only ending's condition in code (`_identity_audit`), unchanged: `held and not real and not self._open_items(skip=self._blocked_items())`. `held`: the lines of `workable()` with accepted and blocked items set aside (at least one is open). `real`: the same lines without the machine class (none: every open line is machine-class). The third part: no item is unbuilt apart from blocked ones. It is the lead's sentence with one addition the spec has (FR-21): accepted and blocked items are set aside first, as D433's ending does. Not changed, because without it a run with one blocked and one unchecked item would loop to Adaptation with nothing to fix. D477 says it in these words.
- New test `test_an_open_build_class_item_never_reaches_the_machine_only_ending`: a build-class line, alone and beside a machine-class one, goes to Adaptation; no outcome, no ending line. It was green before the C4 code (a guard).

### The pip texts

`scripts/py -m pip --version`: "No module named pip" (the project venv is made by uv, without pip). So the texts are from the pip the engine itself runs: a venv made in the scratch folder with `scripts/py -m venv <scratch>/env` (as `runenv.install` makes one), `pip 24.0 (python 3.11)`. This is a deviation from the lead's command, which named the project venv's pip. Commands, run once from the scratch folder, nothing installed (`--dry-run`), only public package names sent to the index:

| case | arguments after `<scratch>/env/bin/python -m pip install --dry-run --no-cache-dir --disable-pip-version-check --target <scratch>/t` | exit | captured |
|---|---|---|---|
| a version that does not exist | `requests==99.0` | 1 | yes; the one line listing every version is left out |
| a package name that does not exist | `no-such-package-zz9-sutra-test==1.0` | 1 | yes, whole |
| a version conflict | `requests==2.31.0 urllib3==1.21` | 1 | yes; stderr whole, of stdout the "The conflict is caused by:" block |
| no network | `--index-url http://127.0.0.1:9/simple --retries 1 --timeout 2 requests==2.31.0` | 1 | yes, whole (a dead local address: nothing left the machine) |
| unknown output | `/no-such-folder-sutra-test` | 1 | yes, whole ("Invalid requirement") |

No text holds a local path or a name. The tests still replace `plan` and `install`: no pip and no network at test time.

### Results

| command (`scripts/py -m pytest ...`) | result |
|---|---|
| the new file, before the code (`~/Downloads/sutra-run-blockers-logs/b3_c4_red.log`) | 4 failed, 38 passed: three pin cases on the old sentence, the no-network case on the rule |
| `tests/engine/test_untested_not_failing.py` | 42 passed |
| `tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py` (`b3_goldens_c4.log`) | 5 failed, 52 passed, 3 skipped: the 5 names and the `E` lines of `b3_goldens_before.log` |
| `tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py` | 3 failed, 50 passed, 1 skipped: the base's 3 vendor names |

Not verified in C4: a network fault whose sign is cut from the 2,000 characters a receipt keeps (D477, known limits); `tests/engine/test_engine_patches.py` and the gate were not run again.

## Review round 1

review.md (on 325bb1db): Approved with comments, 0 P1, 4 P2, 4 P3. One commit, with review.md as the reviewer wrote it.

| finding | state | what was done |
|---|---|---|
| R1-1 (P2) | fixed | `_unchecked()` sets blocked items aside (both `workable()` lists get `accepted + self._blocked_items()`, as `held` and `real` in `_identity_audit`). An item both blocked and unchecked no longer holds a planned real run back. Test `test_an_item_both_blocked_and_unchecked_does_not_hold_the_real_run_back` (the reviewer's probe `p3`) |
| R1-2 (P2) | fixed, the owner's choice | `env_bad_pin`'s reason is "its requirements.txt names a package or version that does not exist or cannot be installed with the others" in `NOT_RUN`, spec, architecture, D477 and the test's `BAD_PIN` |
| R1-3 (P2) | declined in code, by the owner | recorded in D477's and the spec's known limits with the owner's pip 26.2.2 evidence (an index answering 403 or 503 prints the same two lines as a misspelled name). Ticket `ticket-index-refused-reads-as-bad-pin.md` |
| R1-4 (P2) | fixed | (a) `test_a_blocked_item_beside_an_unchecked_one_still_gets_the_ending_and_is_named` (probe `p1`); (b) `test_two_empty_signatures_are_not_the_same_failure` (probe `p4`) |
| R1-5 (P3) | fixed | `test_an_entry_left_by_an_earlier_check_does_not_label_a_rerun_that_ran` (probe `p9`); `test_work_that_is_still_to_be_built_reads_not_built_before_not_checked` |
| R1-6 (P3) | fixed | the ending's message to the Requester lists `self._unchecked() + self._open_items()`, so a blocked item beside an unchecked one is named. The system line is unchanged. Asserted in R1-4a's test |
| R1-7 (P3) | fixed | D477: parked work is set aside too; what the render-check change means for a saved page audit; a network that recovers before a real bad pin is classed machine |
| R1-8 (P3) | fixed | the commit table has every commit; the sentence on `env_bad_pin`'s reason is true again after R1-2, and the C4 section says so |

Vendoring: the three texts changed inside P59's own edits in `scripts/vendor_j2.py`; the derived difference applied to j2.py (12 changed lines; the whole patch equal against 8d470591); `VENDORED.md` from the derived tree; `--check` output equal to `check_before.txt` (527 files, 30 problems, exit 1).

| command (`scripts/py -m pytest ...`) | result |
|---|---|
| `tests/engine/test_untested_not_failing.py` | 47 passed |
| `tests/engine/test_engine_patches.py tests/engine/test_run_blockers.py tests/engine/test_install_no_packages.py tests/engine/test_audit_input_cut.py` | 853 passed |
| `tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py` | 3 failed, 50 passed, 1 skipped: the base's 3 vendor names |

Mutations, one at a time in the worktree's j2.py, the new file run on each, then j2.py restored and compared byte for byte with the saved copy:

| mutation | result |
|---|---|
| R1-1: `_unchecked()` without blocked items set aside | 1 failed: `..._does_not_hold_the_real_run_back` |
| R1-4a (M27): the ending's `real` without blocked items set aside | 1 failed: `test_a_blocked_item_beside_an_unchecked_one_...` |
| R1-4b (M4): the empty-signature rule replaced by `and True` | 1 failed: `test_two_empty_signatures_are_not_the_same_failure` |
| R1-5 (M13): the stale entry not cleared | 1 failed: `test_an_entry_left_by_an_earlier_check_...` |
| R1-5 (M14): `_item_status` without `not waiting and` | 1 failed: `test_work_that_is_still_to_be_built_...` |
| R1-6: the message without `_open_items()` | 1 failed: `test_a_blocked_item_beside_an_unchecked_one_...` |

Not run in this round: the prompt and golden tests, the whole gate (the lead runs it next). `~/.j2` empty before and after.

## Fast lane before the merge (the lead, 2026-12-02)

The owner moved this branch to the fast lane ("fix fast, test lightly, merge, fix anything later"). Numbers D477 and P59 were on no ref of origin and in no open pull request; the placeholders in this folder now carry them (review.md is left as the reviewer wrote it).

| check | result |
|---|---|
| full gate on e0426af1 (after review round 1) | 49 failed, 8 errors, 14578 passed, 429 skipped: the same 57 names and error text as the base's gate (`~/Downloads/sutra-run-blockers-logs/b3_gate_r1.log`, `b1_gate_final.log`) |
| `vendor_j2.py --check` on main ff2ff094, on fix/audit-input-cut and on this branch | 527 files, 30 problems each, the same lines |
| `tests/engine/test_engine_patches.py` whole, `tests/engine/test_audit_input_cut.py`, `tests/engine/test_untested_not_failing.py` | see the pull request |
| `~/.j2` | empty |

Not done on the fast lane: a second review round after the fix-up, the desktop tests, `tests/js/*.mjs`.
