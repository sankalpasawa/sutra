# Implementation: Audit is told what it did not receive
Task: audit-input-cut | Branch: fix/audit-input-cut | Decision: D476 | Patch: P58 | Date: 2026-12-02

Paths are under `sutra-pro/`. Base: origin/main 70908c5a. Nothing is pushed. No pull request. No fetch, no rebase, no beta install, no release. `D476` and `P58` are D476 and P58 in the files code reads (the lead confirmed both free on every origin branch).

## State

| step | state | note |
|---|---|---|
| the owner's five changes | done | spec.md, architecture.md, plan.md and the ticket; see "Before T1" |
| T1 | done | the new tests seen red on the unchanged code: 11 failed, 6 passed, the plan's column |
| T2 | done | 44bdda32 |
| T3 | done | 786c78fd |
| T4 | done | cc05d333 |
| T5 | done | c8e29f18: D475 renumbered to D476 on the owner's word, P58 kept; see "T5" below |
| T6 | done, by the lead | the whole gate on 6df1ce56: 49 failed, 8 errors, 14451 passed; the same 57 names and error text as `main_baseline_70908c5a`. Log: `~/Downloads/sutra-run-blockers-logs/b1_gate.log` |
| review round 1 | done | see "Review round 1" at the end |

## Commits

| hash | subject |
|---|---|
| 44bdda32 | D476: Audit is told what it did not receive; the decision |
| 786c78fd | D476: a cut of Audit's input is said in the prompt, the chat and input_cuts.json; whole files, the item checks' files first (P58) |
| cc05d333 | D476: tests for a cut of Audit's input (P58) |
| 6df1ce56 | D476: the spec, design, plan, implementation notes and the follow-up ticket for a cut of Audit's input |
| c8e29f18 | D476: renumbered to the working number D476 (P58) |
| the commit after c8e29f18 | the review's fix-up (round 1), with review.md |

Author and committer of each are the identity the lead named for this task, passed on the command line (it is not written here: AGENTS.md "Names and paths"). No trailer.

## Before T1: the owner's changes to the approved plan

| # | change | where |
|---|---|---|
| 1 | D476 and P58 are confirmed free | plan.md (head) |
| 2 | every row Audit's cut writes has `mode`: `"packed"` or `"fallback"`; rows of `_capped` get none | spec.md FR-7, FR-8, FR-17, AC-4, AC-9, AC-16, change log; architecture.md "Data model", `_audit_text` step 2, D-1, Risks; plan.md T3 |
| 3 | AC-18: on the fallback path the prompt note, the row (`mode` `"fallback"`), the event and the chat warning are all written, for a changed folder and for a document | spec.md (17 criteria now); architecture.md "Test strategy" and "Traceability"; plan.md's table; the test `test_audit_input_cut_the_fallback_writes_all_four` (2 cases) |
| 4 | T1's red output is saved to `~/Downloads/sutra-run-blockers-logs/b1_red.log` | plan.md T1; "T1" below |
| 5 | `_capped`'s overwrite is not fixed; it is a ticket | `docs/ai/audit-input-cut/ticket-capped-overwrite.md`; `_capped` is untouched (the derived difference names no line of it) |

## T1: prepare, and the new tests red first

Scratch folders (in the session's scratch folder, outside the repository): the pin `ee659fb54aec75bf7f5139516791aee20a0474fa` extracted with `git archive`, a `before` tree and an `after` tree written by `vendor_j2.py --dest`.

| check | result |
|---|---|
| `rtk git log --oneline -1` before any change | 70908c5a |
| `vendor_j2.py --source <pin> --commit <pin> --check`, before | `vendor_j2 --check: 527 files, 30 problem(s)`, `exit 1`; 7 `differs:` lines (`artifacts/types.json`, `conditions/prd.json`, `j2.py`, `j2_artifacts.py`, three files of `templates/prd/`) |
| `grep -c 'doc\[:SITE_LIMIT\], mock, max_tokens=1600)'` in J2's `j2.py` at the pin | 1 |
| `grep -n '    def _publish_out(self, text):'` there | one line (9504) |
| `grep -n '_publish_out(self\|def _out_files\|def pack_files\|def _audit_text' scripts/vendor_j2.py` | nothing |
| J2's walk at the pin (9492-9504) against the vendored lines (12175-12187) | `diff` printed nothing |
| the repository's `VENDORED.md` against the derived `before` one | `cmp`: byte-equal (so the patch table is the script's) |

File: `tests/engine/test_audit_input_cut.py`, 15 tests, 17 cases. Command, on the unchanged code (70908c5a plus the untracked test file):

`scripts/py -m pytest tests/engine/test_audit_input_cut.py > ~/Downloads/sutra-run-blockers-logs/b1_red.log 2>&1`

Result line: `11 failed, 6 passed in 0.93s`. The full output is the file **`~/Downloads/sutra-run-blockers-logs/b1_red.log`** (outside the repository, not committed; it holds temp-folder paths of this Mac).

| test | AC | 70908c5a | decisive line in `b1_red.log` |
|---|---|---|---|
| `..._the_prompt_names_what_was_cut_and_not_received` | AC-3 | red | `AssertionError: assert False` on `tail.endswith(text)`: the prompt ends with the plain slice, there is no note |
| `..._under_the_limit_nothing_changes[no-item-checks]`, `[a-file-check]` | AC-1 | green | |
| `..._whole_files_then_one_cut_file` | AC-2 | red | `assert (False)`: no `d.py` in the prompt |
| `..._each_cut_call_leaves_one_row_and_keeps_earlier_rows` | AC-4 | red | `assert (1 == 3)`: only the builder row |
| `..._one_event_and_one_warning` | AC-5 | red | `ValueError: not enough values to unpack (expected 1, got 0)`: no event |
| `..._the_warning_names_ten_files_and_counts_the_rest` | AC-6 | red | `TypeError: 'NoneType' object is not subscriptable`: no `input_cuts.json` |
| `..._changes_no_verdict_and_adds_no_key` | AC-8 | green | |
| `..._a_document_is_cut_at_the_limit_and_says_so` | AC-9 | red | `assert (True and 150000 > 150000)`: nothing before the 150,000 characters |
| `..._codes_own_check_reads_the_folder` | AC-10 | green | |
| `..._one_audit_call` | AC-11 | green | |
| `..._a_page_audit_is_as_before` | AC-12 | green | |
| `..._item_check_files_go_first` | AC-15 | red | `assert (False)`: path order, not the item checks' files first |
| `..._a_changed_folder_gets_the_plain_cut` | AC-16 | red | `assert (True and 150000 > 150000)` |
| `..._pack_files_edges` | AC-17 | red | `AttributeError: type object 'J2Run' has no attribute 'pack_files'` |
| `..._the_fallback_writes_all_four[a-changed-folder]`, `[a-document]` | AC-18 | red | `assert (True and 150000 > 150000)`: no note; the row, the event and the warning are asserted after it |

The colours are the plan's column, with AC-18 red as planned. No test expected red was green.

Two earlier tries of the same command, before the saved run, showed faults of the made-up run, not of the code, and the helper was corrected (no assertion was loosened): the items had no workflow that paid for them, so code named a passed item UNPAID (the helper now gives each run one done workflow that covers every item); the run had `cycle` 0, which the record gate refuses in `audits.json` (the helper sets `cycle` 1); and a page of 160,000 times the letter `x` took 68 seconds in the page checks (the page is now 6,000 short paragraphs, 0.2 s).

## T2 (44bdda32)

| file | change |
|---|---|
| `docs/DECISIONS.md` | `## D476 — Audit is told what it did not receive: ...` after D474: Sources, Decided, Why, Rejected, Known limits, Diagram |
| `docs/diagram/decisions.json` | the D476 entry, label "audit input cut is said (P58)", `band:DEPARTMENT RUNTIME` |

`scripts/py -m pytest tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py`: `76 passed in 5.72s`.

## T3 (786c78fd)

| file | change |
|---|---|
| `scripts/vendor_j2.py` | the `Edit.patch` comment says "P58"; two `Edit("P58", "j2.py", ...)` at the end of `OTHER_EDITS`, after the P57 edit; `PATCH_NOTES["P58"]` |
| `sutra_app/engine/j2.py` | the same text: `_out_text` ends `return "\n".join(b for _, b, _ in self._out_files())`; new `_out_files`, `pack_files` (static) and `_audit_text` between `_out_text` and `_publish_out` (12175-12270); the last prompt line of `_audit_doc` (14855) is `+ self._audit_text(doc, crit), mock, max_tokens=1600)` |
| `sutra_app/engine/VENDORED.md` | the script's own file from the `after` tree: the P58 row (`j2.py:12028-12125`, `j2.py:14692` in the derived file), the shifted ranges of the later patches, `,P58` and the derived hash `60d7c46f6dad...` in the `j2.py` row's last column (the file's own hash was `ba3dc40181c7...`; an earlier text of this line gave `93e2a62bd1ff...`, which is the column before it, J2's own file; the column holds the derived hash, as main does since D474) |
| `tests/engine/test_engine_vendor.py` | the id test's name (`..._p1_to_p58_...`) and docstring, `range(1, 59)`, the mark `"P58": ("j2.py", "def _audit_text")` |

What the new code does, in the order of `_audit_text(doc, crit)`:

1. `len(doc) <= SITE_LIMIT`: returns `doc`. Nothing else runs.
2. A folder whose `_out_files()` blocks, joined by newlines, equal `doc`: `pack_files(files, SITE_LIMIT, first)`; `first` is the set of `file-exists` and `test-passed` targets of the audited items that `target_ok` accepts (a list gives its first entry), normalised. Row `mode` `"packed"`.
3. Otherwise (a document, a folder that changed, a form with a main file): `doc[:SITE_LIMIT]`, row `mode` `"fallback"`, `files` 0, `cut` and `not_received` empty.
4. In both cases: the rows of `input_cuts.json` are read once (`_read`) when the object has none yet, the row is appended and saved; one `input_cut` event (agent `code`); one system message with `warning=True`; the note is returned in front of the text.

The texts of the note, the event and the two warnings are architecture.md "Interfaces", word for word.

Proofs:

| proof | result |
|---|---|
| `vendor_j2.py --dest <after>` | `527 files written`, exit 0: both anchors accepted |
| derived `j2.py` before against after (`j2_derived.diff`) | 95 changed lines in two places: `_out_text` to `_publish_out` (four hunks, because unchanged lines of the walk stand between the changed ones) and the one line of `_audit_doc`. No line of `_audit_site`, `_page_context`, `_doc_prompt` or `_capped` (`grep` found none), nothing of the reply format (AC-12's second half) |
| the lines put into `j2.py` equal the derived lines (`derived.txt` against `applied.txt`) | the `diff` printed nothing; 95 lines each |
| the repository's patch table equals the derived one, before the change | the `diff` printed nothing; the whole file was byte-equal |
| `vendor_j2.py --check` before against after (`check_before.txt`, `check_after.txt`) | the `diff` printed nothing: `527 files, 30 problem(s)`, `exit 1`, the same 7 `differs:` files; `VENDORED.md` is not among them |
| `rtk git status` | no file under `tests/engine/golden/` or `sutra_app/library/` |

Tests after the patch, one process at a time:

| command | result |
|---|---|
| `scripts/py -m pytest tests/engine/test_audit_input_cut.py` | first `2 failed, 15 passed`: two expectations of the test file itself were wrong (deviation 4); after their correction `17 passed in 1.02s` |
| `scripts/py -m pytest tests/engine/test_audit_input_cut.py -k the_prompt_names_what_was_cut` | `1 passed, 16 deselected` |
| `scripts/py -m pytest tests/engine/test_engine_vendor.py` | `3 failed, 45 passed, 1 skipped`. The three are in `main_baseline_70908c5a.txt`: `test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`. The id test and the mark test pass |
| `scripts/py -m pytest tests/engine/test_engine_patches.py` (whole file, no `-k`) | `594 passed in 35.25s` |
| `scripts/py -m pytest tests/engine/test_run_blockers.py tests/engine/test_plan_runs_documents.py` | `273 passed in 17.54s` |
| `scripts/py -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py tests/library/test_lib_records.py tests/test_ownership.py` | `10 failed, 164 passed, 3 skipped`. All ten names are in `main_baseline_70908c5a.txt`: 3 in `test_engine_prompts.py` (`[prd]`, `[design_docs]`, the recorder test), 2 in `test_engine_fn_golden.py`, 5 in `test_lib_records.py` |

For each of the 13 failing names, the first 70 characters of its error line equal the line of the same name in `main_baseline_70908c5a.log`. No golden file was changed or re-recorded.

## T4 (cc05d333)

The test file as corrected in T3. `scripts/py -m pytest tests/engine/test_audit_input_cut.py`: `17 passed in 1.59s`. `scripts/py -m pytest tests/test_ownership.py`: `1 passed`. Read once more against AC-1 to AC-6, AC-8 to AC-12 and AC-14 to AC-18.

## Deviations from the plan

| # | plan | done | why |
|---|---|---|---|
| 1 | block sizes: "`150_000 - (100_012 + 1 + 312 + 1)` = 49,674" | the tests compute the sizes with `len()`: a block of `a.md` is 100,013, of `d.py` 313, the part of `b.py` 49,672 | `--- a.md ---` and its newline are 13 characters, not 12. The rule `len(path) + 9` of architecture.md is right; only the plan's sum was one short per block |
| 2 | the P58 edits "at the end of `J2_EDITS`, after the P57 edit" | at the end of `OTHER_EDITS`, after the P57 edit | P57's edit is in `OTHER_EDITS` on this base (as install-no-packages/implementation.md records after its rebase) |
| 3 | `VENDORED.md`: replace the patch table and the `j2.py` row by hand | the whole file copied from the `after` tree | the file was byte-equal to the derived one before, and the derived difference is exactly those lines (the P58 row, the shifted ranges, the `j2.py` row), so the result is the same |
| 4 | T4: the test file "changed since [T1] only if a step said why" | two expectations corrected after T3, with the editor tool | (a) `check_record("input_cuts.json", rows)` returns one `Checked` for the list file, not one per row: the test asserted three; it now asserts `["run_file.list"]`. (b) the made-up document `"# T\n\n" + "x" * 160_000` is 160,005 characters, not 160,006. Both were the test's own arithmetic, not the code's behaviour; no assertion was removed or loosened (the document test gained `len(doc) == 160_005`). `b1_red.log` is of the file before these two corrections; both tests are red there at an earlier assertion the corrections do not touch (`1 == 3`, and `150000 > 150000`) |
| 5 | AC-12: "a `j2ft.J2Run` with no `_apply_output` (a page)", a page of `"x" * 160_000` | `run._apply_output("website")`, and a page of 6,000 short paragraphs (168,026 characters) | the page type is named instead of relied on as a default; one unbroken word of 160,000 letters took 68 s in the existing page checks |
| 6 | AC-1 "the same in both cases" | each case asserts that the prompt ends with the label line and the whole stored text, which is the same text in both; the two prompts are not compared with each other | two cases of one parametrised test; equal ends follow from equal stored text |
| 7 | AC-15: "a second `file-exists` on `c.py`" | the second check's target is `./c.py` | it shows FR-16's normalisation and the "counts once" rule in one check |
| 8 | AC-8: the plan's helper list | `folder()` also gives the run `cycle` 1 and one done workflow covering every item | without them `_turn_audit` on a made-up run names a passed item UNPAID and the record gate refuses `audits.json`; see T1 |
| 9 | AC-10 | the two assertions about `c.py` not being received run only when `input_cuts.json` exists | so the test is green on 70908c5a as the plan's column says; after the patch they always run |
| 10 | plan.md names no commit for `docs/ai/audit-input-cut/` | one docs commit at the end | the owner's change 1 to 3 ("the T2 commit or a docs commit of their own") |
| 11 | the scratch folders as `$W`, `$J2SRC`, `$BEFORE`, `$AFTER` | fixed folders in the session's scratch folder | shell variables do not last between commands here |

One slip to report: the first attempt to correct three lines of the new test file was a script, which the rule "test files only with the editor tool" forbids. The harness refused the command before it ran, nothing was changed by it, and the corrections were made with the editor tool.

## `~/.j2`

`ls -A ~/.j2` printed nothing before T1, after the red run, after T3's test commands and after the last test run: the folder is empty throughout.

## Not verified

- The whole gate (T6), the JavaScript and desktop steps: the lead's.
- Whether D476 and P58 are still free at push time (T5): no fetch was made here.
- Whether the `audit` digests inside the `prd` and `design_docs` prompt goldens are unchanged: both tests are red on main for other reasons (the outcome differs), so their colour says nothing. FR-1 is shown by AC-1 instead.
- The error text of the 13 baseline failures beyond the first 70 characters of each line.
- A real model's reading of the note; the beta app; a live run. Nothing was installed.
- Windows paths: `pack_files` turns `os.sep` into `/` for names; no test runs with a backslash separator.
- A folder with sub-folders in a cut call (the walk is the moved code and the existing folder tests pass; the new tests use flat folders).
- Lint: analysis.md names no lint or format command, so none was run.
- `b1_red.log` against the final test file (deviation 4).

## Follow-ups

- The lead: T6 on cc05d333 (or the docs commit after it), expected 17 more passes and the baseline's 57 names; T5 if a number was taken.
- `_capped` writes over earlier rows in a reopened run: `ticket-capped-overwrite.md`.
- Option B or C, from the `input_cuts.json` rows of real runs (`mode`, `chars`, `not_received`).
- The prompt note, event and row for `_audit_site`.
- `prototypes/j2` has the same silent cut; its owner's to fix.

## T5: renumbered D475 to D476 (the owner's word; P58 kept)

Why: another pull request takes D475. The patch number P58 stays. Everything above that says D476 said D475 when it was written; the first four commits' files said D475 until this commit. `D476` and `P58` in these documents and in the commit messages are as they were.

| step | command or check | result |
|---|---|---|
| before | `grep -rn D476 .` | no hit: the number was free in the tree |
| before | `grep -rc D475 .` | 11 files, every hit a line of this change (no D475 existed on 70908c5a) |
| the two test files | the editor tool, one line each: the docstring of `tests/engine/test_audit_input_cut.py`, the id test's docstring in `tests/engine/test_engine_vendor.py` | done |
| the other nine files | every `D475` replaced by `D476`: `j2.py` (5 lines), `scripts/vendor_j2.py` (7), `docs/DECISIONS.md` (1), `docs/diagram/decisions.json` (1), and the four documents of this folder | done |
| `vendor_j2.py --source <pin> --commit <pin> --dest <a new empty folder>` | derived again | `527 files written`, exit 0 |
| derived `j2.py` (before against the new one) against the repository's `j2.py` (70908c5a against now) | `diff` of the two lists of changed lines | nothing printed; 95 lines each: the patch text in `vendor_j2.py` and in `j2.py` is still the same |
| `sutra_app/engine/VENDORED.md` | copied from the new derived tree; `cmp` | byte-equal. Two lines differ from the T3 file: P58's row (its note says D476) and the `j2.py` row, whose last column is now `5995c88df12b...` (the file's own hash is `f2582bb38591...`) |
| `vendor_j2.py --check`, against `check_before.txt` | `diff` | nothing printed: `527 files, 30 problem(s)`, `exit 1` |
| after | `grep -rn D475 .` | 0 lines |
| `scripts/py -m pytest tests/engine/test_audit_input_cut.py tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py` | one process | `3 failed, 67 passed, 1 skipped`; the three are the baseline's vendor failures (`test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`) |
| `ls -A ~/.j2` | before and after | empty |

No gate was run for this step by the developer, and `tests/engine/test_engine_patches.py` was not run.

## Review round 1 (review.md, 2026-12-02, on c8e29f18: Approved with comments; 0 P1, 1 P2, 5 P3)

The owner approved one fix-up commit for all six findings. review.md is committed with it as the reviewer wrote it.

| ID | Sev | state | what was done |
|---|---|---|---|
| R1-1 | P2 | fixed | New test `..._the_note_names_two_hundred_files_and_counts_the_rest` (AC-19): 1 file cut and 259 not received; the note names exactly 200 files (the cut one and `names[1:200]`) and its list ends `+60 more files`. A change of the 200 changes the named list and the count, so the reviewer's mutation (200 to 5) fails it |
| R1-2 | P3 | recorded | D476 "Known limits" and spec.md "Known limit of A+" name the cause: a real run that writes into the built folder (Python's `__pycache__` with the sandbox off) makes a later audit of that version take the fallback, recorded as `mode: "fallback"`. No code change; a fix is its own patch (Follow-ups) |
| R1-3 | P3 | fixed | Two guards in `_audit_text`: `item_checks` is read only when it is a dict (otherwise no file goes first), and the read-back of `input_cuts.json` is taken only when it is a list (otherwise no earlier rows). Test `..._an_odd_shape_does_not_stop_a_cut_call` (AC-21, 2 cases) calls `_audit_text` itself, so no other reader of the charter runs in it |
| R1-4 | P3 | fixed | (a) AC-15's test has two more checks whose target `target_ok` refuses, the number 5 on `file-exists` and an empty list on `test-passed`: without `target_ok` the first raises in `os.path.normpath` and the second in `[0]`. (b) AC-1's test asserts `"input_cuts" not in run.__dict__` |
| R1-5 | P3 | fixed | The State table (T5, T6, this round) and the commit table (6df1ce56, c8e29f18, the fix-up) above. Also corrected in the T5 commit: the derived hash of T3 |
| R1-6 | P3 | fixed (the owner's addition) | The note's list of names is bounded by characters too: `listed` keeps names while there are fewer than the cap of names and the entries with their separators stay within 8,000 characters, then says `+N more files`, N being the names not kept. Test `..._the_note_names_at_most_8000_characters_of_files` (AC-20): 99 files with names of 197 characters not received; the listed part is at most 8,000 characters, one more entry would pass it, the count is right, the note is under 9,000 characters and the row still names all 99. spec.md FR-5, FR-9, A-1; architecture.md "Interfaces" |

One form for the count of the rest: **`+N more files`** is kept, in the prompt note and in the chat warning. The earlier `and N more` is gone from the code, the spec and the design; AC-6's test now expects `+4 more files` (the wording changed by the owner's decision, the count and the ten names are as before).

Deviations in this round:

| # | asked | done | why |
|---|---|---|---|
| 12 | "about 8,000 characters of names" | exactly 8,000, counted on the entries of the `Not received:` line (name, size, and the `; ` between entries); the `Cut` line, one file, is outside it. The same helper bounds the chat's list (10 names) | one number in one helper; a path can be at most about 1,000 characters, so the one `Cut` line cannot grow the note much |
| 13 | AC-21 through `_audit_doc` | through `_audit_text` | `_audit_doc` has other readers of the charter before the changed line; the guards are in `_audit_text` |

Files changed in this round: `scripts/vendor_j2.py` (the P58 edit's text and `PATCH_NOTES["P58"]`), `sutra_app/engine/j2.py` (the same 3 places in `_audit_text`), `sutra_app/engine/VENDORED.md` (derived again), `tests/engine/test_audit_input_cut.py` (3 new tests, 4 cases; 3 lines in existing tests), `docs/DECISIONS.md`, and the documents of this folder. Not changed: `_capped`, any golden file, `sutra_app/library/`, the reply format, `SITE_LIMIT`.

Proofs and tests of this round (one pytest process at a time; no gate; `tests/engine/test_engine_patches.py` whole, no `-k`):

| check or command | result |
|---|---|
| `vendor_j2.py --source <pin> --commit <pin> --dest <a new empty folder>` | `527 files written`, exit 0 |
| the 70908c5a `j2.py` with the two P58 edits of `scripts/vendor_j2.py` applied, against `j2.py` on disk | equal, byte for byte. The same for the derived trees: `before` plus the two edits equals the new derived `j2.py` |
| the changed lines, derived against applied | 102 lines each, the same lines (`diff` of the two sorted lists printed nothing). Unsorted, `diff` reports one blank line at another position in the two lists: the two diffs attach an unchanged blank line to different hunks |
| `sutra_app/engine/VENDORED.md` | the new derived file, `cmp` byte-equal. P58's row is `j2.py:12028-12132; j2.py:14699`; the `j2.py` row's last column is `bdcf48e2fa77...` (the file's own hash is `057648bdb42b...`) |
| `vendor_j2.py --check` against `check_before.txt` | `diff` printed nothing: `527 files, 30 problem(s)`, `exit 1` |
| `scripts/py -m pytest tests/engine/test_audit_input_cut.py tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py` | `3 failed, 71 passed, 1 skipped`; the three are the baseline's vendor failures (`test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`). The new test file alone: 21 cases, all pass |
| `scripts/py -m pytest tests/engine/test_engine_patches.py tests/engine/test_run_blockers.py tests/engine/test_plan_runs_documents.py` | `867 passed in 54.94s` |

Mutations, each a temporary one-line edit of `sutra_app/engine/j2.py`, the new test file run, then the file put back from a copy (`cmp` with the copy: equal after each; `rtk git diff --stat` before the commit shows only the files of this fix-up):

| mutation | result | failing tests |
|---|---|---|
| the note's 200 changed to 5 (R1-1) | 2 failed, 19 passed | `..._the_note_names_two_hundred_files_and_counts_the_rest`, `..._the_note_names_at_most_8000_characters_of_files` |
| `target_ok(k)` removed (R1-4a) | 1 failed, 20 passed | `..._item_check_files_go_first` |
| `self.input_cuts = []` under the limit (R1-4b) | 2 failed, 19 passed | `..._under_the_limit_nothing_changes`, both cases |
| the 8,000 changed to 80,000 (R1-6; not asked, added) | 1 failed, 20 passed | `..._the_note_names_at_most_8000_characters_of_files` |

The four new cases were not run on 70908c5a: they are expected red there (no `_audit_text`, no note), and that was not seen. `b1_red.log` is of the 17 cases of round 0.

`ls -A ~/.j2` printed nothing before and after these runs.

Not verified in this round: the whole gate on the fix-up (the lead's, after the rebase); `tests/engine/test_engine_prompts.py`, `test_engine_fn_golden.py` and `tests/library/` were not run again (no file they read was changed; the prompt changes only in a cut call, as before).

## Before the push (the lead, 2026-12-02)

| step | result |
|---|---|
| rebase onto origin/main ff2ff094 (#243, which took D475) | six commits, head 7e199bda. Two conflicts, `docs/DECISIONS.md` and `docs/diagram/decisions.json`: both decisions kept, #243's as D475 and this one as D476 |
| baseline, full gate on ff2ff094 | 50 failed, 8 errors, 14509 passed, 429 skipped: 58 names (`~/Downloads/sutra-run-blockers-logs/main_baseline_ff2ff094.log`, `.txt`) |
| failing-first, the final test file on unpatched ff2ff094 | 15 failed, 6 passed (`~/Downloads/sutra-run-blockers-logs/b1_red_final.log`) |
| full gate on 7e199bda | 49 failed, 8 errors, 14531 passed, 429 skipped: 57 names, each in the baseline with the same error text; no new name (`b1_gate_final.log`, `b1_gate_final.names`) |
| the one baseline name not in this gate | `tests/ops/test_api_ops.py::test_the_engine_settings_source_is_defaults_then_the_file_then_the_environment`: a fault of that test, see `ticket-api-ops-77.md`. Not fixed and not caused by this branch |
| desktop tests (`npm test` in `desktop/`, with the main checkout's `node_modules` linked in for the run) | 134 passed, 0 failed, 1 skipped on ff2ff094 and on 7e199bda; the same test names (`main_desktop_ff2ff094.log`, `b1_desktop_final.log`) |
| `tests/js/*.mjs` | not run: the gate stops at pytest, which is red on main |
| numbers | D476 and P58 were on no ref of origin and in no open pull request at push time; the placeholders in this folder now carry them (review.md is left as the reviewer wrote it) |
| `~/.j2` | empty after every run |

The fix-up of review round 1 was not reviewed again; its own tests, the three mutations and the gate cover it.
