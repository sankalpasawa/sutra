# Review: Audit is told what it did not receive
Task: audit-input-cut | Branch: fix/audit-input-cut | Decision: D??? | Patch: P???

## Round 1  (2026-12-02, commit c8e29f18, base origin/main 70908c5a)

Verdict: Approved with comments

No must-fix. The code does what the spec asks, the vendored lines equal what the script derives, an under-limit call is unchanged, and the failing-first claim is true. One should-fix is a missing test. Five notes. Paths are under `sutra-pro/`; `<scratch>` is the session's scratch folder, outside every worktree.

Counts: 0 P1, 1 P2, 5 P3.

### Findings

| ID | Sev | File:line | Finding | Evidence | Smallest fix |
|---|---|---|---|---|---|
| R1-1 | P2 | `sutra_app/engine/j2.py:12269`; `tests/engine/test_audit_input_cut.py` (no test) | FR-5's cap of 200 names in the prompt note has no test. The code is right, but a change of the number passes every test. | Mutation in a scratch copy of the engine: `listed(gone, 200 - len(cut), '; ')` changed to `listed(gone, 5, '; ')`, then the new test file run on it: `17 passed`. The real code, probed with 1 cut file and 249 not received: the `Not received:` line holds 199 names and ends `and 50 more`. | One test: a folder with more than 200 files not received; assert the note names 200 files in all (the cut one included) and ends `and N more`. |
| R1-2 | P3 | `sutra_app/engine/j2.py:12228`; `docs/DECISIONS.md` D476 "Known limits" | A concrete cause of the fallback, not named anywhere: a Python real run without the sandbox writes `__pycache__` into the built folder, so an audit of that same version no longer rebuilds the stored text and gets the plain cut. The cut is still said four ways, so no requirement is broken (FR-17). | Probe: F-big plus `main.py` that imports `helper.py`, published; `j2ft.real_run(out, {"folder": <plan>, "command": [python, "main.py"]}, 30)` with the sandbox off: `ran True, exit 0`; the folder then holds `__pycache__`; `_out_text() == stored` is `False`; the next `_audit_doc` writes `mode` `"fallback"`. Not confirmed: that a normal run audits a version again after its real run with no build between (the real run is step 7, after the audits), and the sandboxed case (macOS and Linux live, where the built folder is read-only). | Add the cause to D476's "Known limits" and to the follow-ups. A code fix (the real run's environment, or a list kept at publish) is its own patch. |
| R1-3 | P3 | `sutra_app/engine/j2.py:12232`, `:12240` | Two shapes raise `AttributeError` in a cut call: `goal["item_checks"]` that is not a dict, and an `input_cuts.json` that holds a non-empty object instead of a list. Neither is reachable through code's own writers (`_item_checks_from` makes a dict; `save` writes the list), and `:6630` reads `item_checks` the same way. | Probe: `item_checks` as a list: `AttributeError 'list' object has no attribute 'get'`; the file as `{"rows": [...]}`: `AttributeError 'dict' object has no attribute 'append'`. A check that is not a dict, a target that is a number, a list on `file-exists`, `[]` and `[5]` on `test-passed`, `/c.py`, `C.PY`, an item not audited, `goal` None: all packed, no error. | None needed now. If wanted: `isinstance(..., list)` on the read-back. |
| R1-4 | P3 | `tests/engine/test_audit_input_cut.py:122-129`, `:274-288` | Two more mutations pass all 17 cases. (a) `target_ok(k)` removed from `:12233`: only it keeps `os.path.normpath` from a target that is not a string; no test has one. (b) `self.input_cuts = []` set in the under-limit branch: AC-1 checks the file, the events and the chat, not the object. | Mutations run as in R1-1: `17 passed` each. Ten other mutations were caught (see "Mutations"). | (a) one more check in AC-15 with a number as target. (b) `assert "input_cuts" not in run.__dict__` in AC-1. |
| R1-5 | P3 | `docs/ai/audit-input-cut/implementation.md:15-16`, `:20-25` | The State table says T5 and T6 are "not done", and the commit table has four rows. T5 is done (the section at the end, commit c8e29f18) and the lead's gate log exists. | Read at HEAD; `git log --oneline 70908c5a..HEAD` gives five commits. | Set both rows; add the c8e29f18 row. |
| R1-6 | P3 | `sutra_app/engine/j2.py:12264-12270`; spec.md A-1 | The note is bounded in names (200), not in characters. With long paths it is large: it is added on top of the 150,000. | Probe: 900 files that are not text with names of 208 characters: the note is 45,755 characters. | None now; A-1 accepts it. Say the number in A-1 if kept. |

Things I looked for and did not find:

- An off-by-one in `pack_files`. 4,000 random cases (0 to 7 files, limits 1 to 160, text and not-text, a random `first`) against my own reading of FR-2 and FR-3: 0 mismatches; the text is never over the limit. Exactly 150,000 characters: unchanged, no attribute, no file, no event. 150,001: one row, `kept` 150,000.
- A difference in `_out_text`. Against the 70908c5a body on a folder with sub-folders, a dot folder, a dot file, an empty file, a file that is not UTF-8, a name with a space and an accent, and `\r\n`: equal. The main-file branch is untouched in the diff.
- A packed text that differs from what the checks read. Packing happens only when the walk's blocks joined by newlines equal the stored text, so every block sent is a piece of it. A changed folder took the fallback (AC-16; mutation M7 is caught).
- A keyword rule. Only `type` and `target` of an item's check are read, the target through `target_ok`. `sub/../c.py` is read as `c.py`; ` c.py ` and `C.PY` match nothing (exact compare, as FR-16 says).
- A contradiction with `agents/j2/audit.md`. Line 38 says "Use `BLOCKED_BY_EVIDENCE` when evidence is absent; do not guess." The note says the same for a file not received. The reply format still asks one finding per item; the note does not change that.
- Text in a call that is not cut. `_audit_text` returns `doc` on its first line when `len(doc) <= SITE_LIMIT`; the derived difference has no other line of `_audit_doc`.
- `_capped` made worse. Audit's cut first, then `_capped`: the file's earlier row stays (`['W-2', 'audit', 'W-9']`). `_capped` first: the earlier row is gone before Audit's cut (`['W-9', 'audit']`), which is the ticketed fault as it was. Neither order loses an Audit row within one run object.
- A row the record gate refuses. Rows with 100 to 6,000 `not_received` entries: accepted. 5,001 rows in the file: refused (`MAX_LIST`), not reachable by a run.
- A sub-folder problem. `tests/test_z.py` named by a `test-passed` check: packed, sent first.
- Something over-built. No option, file or helper beyond the spec.
- The fixture-order fault (install-no-packages R1-1). The new file takes `j2ft`, `sort_run` and `mock_mode` only, never `j2env`; no test in it installs or starts a process (`_conditions` is replaced; the page checks are the stub of `fresh_j2`).
- An owner name, login or home path in an added line: `grep` on the added lines of the diff, 0 hits.

### Spec coverage

| AC | Test (`test_audit_input_cut_...`) | 70908c5a (my run) | HEAD | Would it fail if the behaviour broke? |
|---|---|---|---|---|
| AC-1 | `under_the_limit_nothing_changes` (2 cases) | pass | pass | yes for prompt, chat, event, file; not for the object (R1-4b) |
| AC-2 | `whole_files_then_one_cut_file` | fail | pass | yes (M5, M12) |
| AC-3 | `the_prompt_names_what_was_cut_and_not_received` | fail | pass | yes for the note's lines and the reply format; the 200 cap is not tested (R1-1) |
| AC-4 | `each_cut_call_leaves_one_row_and_keeps_earlier_rows` | fail | pass | yes (M3: no read-back fails it) |
| AC-5 | `one_event_and_one_warning` | fail | pass | yes |
| AC-6 | `the_warning_names_ten_files_and_counts_the_rest` | fail | pass | yes (M11) |
| AC-8 | `changes_no_verdict_and_adds_no_key` | pass | pass | yes: stored rows compared with an uncut run's |
| AC-9 | `a_document_is_cut_at_the_limit_and_says_so` | fail | pass | yes; `input` is not asserted (probe: `prd.md`) |
| AC-10 | `codes_own_check_reads_the_folder` | pass | pass | yes; the two `c.py` lines run only after the patch, as deviation 9 says |
| AC-11 | `one_audit_call` | pass | pass | yes |
| AC-12 | `a_page_audit_is_as_before`; second half by the derived difference | pass | pass | yes; the difference has two places, neither in `_audit_site`, `_page_context`, `_doc_prompt` or `_capped` |
| AC-13 | the listed files | n/a | same names as base | confirmed: see "Tests run" |
| AC-14 | reading the file | n/a | holds | temp folders, mock model, no process, no network |
| AC-15 | `item_check_files_go_first` | fail | pass | yes (M4, M9); not for the `target_ok` guard (R1-4a) |
| AC-16 | `a_changed_folder_gets_the_plain_cut` | fail | pass | yes (M7) |
| AC-17 | `pack_files_edges` | fail | pass | yes (M1, M2, M5, M12) |
| AC-18 | `the_fallback_writes_all_four` (2 cases) | fail | pass | yes |

FR-1 to FR-9, FR-13 to FR-17 and NFR-1 to NFR-8 are covered by the rows above, except FR-5's cap (R1-1). No deviation from architecture.md beyond the eleven implementation.md lists; none changes behaviour.

### Tests run

One pytest process at a time. `PY` is `scripts/py`.

| # | Command | Result |
|---|---|---|
| 1 | The new test file copied to `<scratch>/baseline/tests/engine/` (beside links to the baseline worktree's conftests and test helpers), run from the clean 70908c5a worktree: `PY -m pytest -p no:cacheprovider --rootdir <scratch>/baseline <scratch>/baseline/tests/engine/test_audit_input_cut.py` | `11 failed, 6 passed in 1.71s`; the engine in the tracebacks is the baseline worktree's `j2.py` |
| 2 | The 11 names and their error lines against `~/Downloads/sutra-run-blockers-logs/b1_red.log` | the same 11 names, the same error line for each (`assert False`, `assert (False)`, `assert (1 == 3)`, `ValueError: not enough values to unpack`, `TypeError: 'NoneType' ...`, four times `150000 > 150000`, `AttributeError ... 'pack_files'`). The two corrections made after that log (deviation 4) do not change which tests are red or where |
| 3 | On the branch: `PY -m pytest tests/engine/test_audit_input_cut.py tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py tests/library/test_lib_records.py` | `8 failed, 178 passed, 1 skipped`. The 8 (3 of `test_engine_vendor.py`, 5 of `test_lib_records.py`) are all in `main_baseline_70908c5a.txt`; the 17 new cases pass; the id test and the mark test pass |
| 4 | My probes, `<scratch>/b1/tests/engine/test_probe.py` and `test_probe2.py`, on the branch's engine | `20 passed`, `2 passed`; their printed lines are the evidence quoted above |
| 5 | Mutations: the branch's `sutra_app` copied to `<scratch>/mut`, one line of `j2.py` changed there, the new test file run with that copy first on the path | see "Mutations" |
| 6 | The lead's gate logs, read only: `sort b1_gate.names` against `sort main_baseline_70908c5a.txt` | no difference, 57 names; `49 failed, 14451 passed, 389 skipped, 8 errors` against the base's `49 failed, 14434 passed`: 17 more passes |

Vendoring (no pytest): the pin `ee659fb5...` extracted with `git archive ... prototypes/j2` into `<scratch>/pin`; each worktree's own `vendor_j2.py --source <pin> --commit <pin> --dest <scratch>/before|after`: `527 files written` twice.

| check | result |
|---|---|
| derived `j2.py` before against after, and the repository's `j2.py` at 70908c5a against HEAD | 95 changed lines each; `cmp` of the two lists: equal |
| `before` against `after`, whole trees | two files differ: `j2.py` and `VENDORED.md` |
| the repository's `VENDORED.md` against the derived one | byte-equal on the branch, and byte-equal on the base |
| `vendor_j2.py --check` on the base and on the branch | the same output: `527 files, 30 problem(s)`, exit 1 |
| `git diff --name-only 70908c5a..HEAD` | 12 files; none under `tests/engine/golden/`, `sutra_app/library/` or `prototypes/` |
| `tests/engine/test_engine_vendor.py` | `range(1, 59)`, the mark `"P58": ("j2.py", "def _audit_text")` |
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | the D476 section and entry are there; `tests/test_diagram_decisions.py` passes |

#### Mutations

| mutation of `j2.py` (scratch copy) | result |
|---|---|
| none | 17 passed |
| `size + need <= limit` to `<` | 1 failed (AC-17) |
| `room > len(c[0]) + 9` to `>=` | 1 failed (AC-17) |
| the read-back replaced by `[]` | 1 failed (AC-4) |
| `first` not passed to `pack_files` | 1 failed (AC-15) |
| the joining newline not counted | 5 failed |
| the newline before the cut file not counted | 6 failed |
| the rebuild test removed (`packed = bool(files)`) | 2 failed (AC-16, AC-18) |
| any string target taken, whatever the type | 1 failed (AC-15) |
| the chat's 10 changed to 12 | 1 failed (AC-6) |
| the note's 200 changed to 5 | 17 passed (R1-1) |
| `target_ok(k)` removed | 17 passed (R1-4a) |
| `self.input_cuts = []` under the limit | 17 passed (R1-4b) |

`~/.j2`: `ls -A ~/.j2` printed nothing before the first run and after each run above. Both worktrees: `git status --short` printed nothing after the runs (before this file was written).

### Not verified

- A real model's reading of the note; a live run; the beta app. Nothing was installed and `scripts/live_smoke.py` was not run.
- The whole gate: read from the lead's logs, not run here. `tests/engine/test_engine_patches.py`, `test_engine_prompts.py` and `test_engine_fn_golden.py` were not run by me.
- R1-2 under the sandbox, and whether a normal run audits a version again after its real run with no build between.
- What a rehydrated folder run holds in `sites` (`rehydrate.py` reads `site/v<n>` files, which a folder form does not write). Read only: a run object without `input_cuts` reads the file's rows first, and `calls` is restored, so the `call` number goes on.
- The dollar gate stopping the Audit call after the row is written: read in D476's "Known limits", not run.
- Windows paths (a backslash separator).
- Whether D476 and P58 are still free at push time.

### Earlier findings

None: this is round 1.
