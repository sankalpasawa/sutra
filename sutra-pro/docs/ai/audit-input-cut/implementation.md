# Implementation: Audit is told what it did not receive
Task: audit-input-cut | Branch: fix/audit-input-cut | Decision: D??? | Patch: P??? | Date: 2026-12-02

Paths are under `sutra-pro/`. Base: origin/main 70908c5a. Nothing is pushed. No pull request. No fetch, no rebase, no beta install, no release. `D???` and `P???` are D476 and P58 in the files code reads (the lead confirmed both free on every origin branch).

## State

| step | state | note |
|---|---|---|
| the owner's five changes | done | spec.md, architecture.md, plan.md and the ticket; see "Before T1" |
| T1 | done | the new tests seen red on the unchanged code: 11 failed, 6 passed, the plan's column |
| T2 | done | 44bdda32 |
| T3 | done | 786c78fd |
| T4 | done | cc05d333 |
| T5 | not done | the lead's, only if a number is taken |
| T6 | not done | the lead's: the whole gate |

## Commits

| hash | subject |
|---|---|
| 44bdda32 | D???: Audit is told what it did not receive; the decision |
| 786c78fd | D???: a cut of Audit's input is said in the prompt, the chat and input_cuts.json; whole files, the item checks' files first (P???) |
| cc05d333 | D???: tests for a cut of Audit's input (P???) |
| the commit after cc05d333 | D???: the spec, design, plan, implementation notes and the follow-up ticket for a cut of Audit's input |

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

Why: another pull request takes D475. The patch number P58 stays. Everything above that says D476 said D475 when it was written; the first four commits' files said D475 until this commit. `D???` and `P???` in these documents and in the commit messages are as they were.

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
