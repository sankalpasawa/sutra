# Plan: Audit is told what it did not receive
Branch: fix/audit-input-cut (already cut from origin/main at 70908c5a; do not switch)

Inputs: spec.md (Refined), architecture.md. Commands run from `sutra-pro/`. Line numbers are of 70908c5a. The decision and the patch are `D???` and `P???` in this folder and in every commit message; in the files of the change they are the working numbers D476 and P58 (architecture.md D-7, spec Q-8). The lead confirmed both free on every origin branch on 2026-12-02 (highest: D474, P57).

The owner approved this plan on 2026-12-02 with five changes, all written in below: the numbers above; a `mode` key on every row of Audit's cut (spec FR-8); AC-18 and its test; T1's red output saved to `~/Downloads/sutra-run-blockers-logs/b1_red.log` and named in `implementation.md`; `_capped`'s overwrite is not fixed, it is the ticket `ticket-capped-overwrite.md`.

## Rules for every step

| rule | detail |
|---|---|
| commits | one per step T2, T3, T4. T1 and T6 make none; T5 only if a number was taken |
| message | starts `D???:`, one plain sentence, as `rtk git log --oneline -8` shows for D472 to D474 |
| author | the identity the launching agent names for this task, passed on the command line (`git -c user.name=... -c user.email=... commit`). It is not written in any file (AGENTS.md "Names and paths") |
| trailers | none: no Co-Authored-By, no other trailer |
| staging | `git add <each file named in the step>`; never `git add -A` or `git add .` |
| never | push, open a pull request, install the beta, release, switch or create a branch, run `scripts/live_smoke.py` |
| scope | `sutra-pro/` only. Never `prototypes/j2`, `~/.sutra-pro`, `~/.sutra-pro-beta`, any real run folder. `sutra_app/library/` is not changed (spec NFR-6) |
| git | plain `git status`, `git log` and `git diff` are blocked by a hook here: use `rtk git ...` or put `RTK_SKIP=1` in front |
| one pytest at a time | never start a pytest while another runs on this Mac (parallel runs gave false failures). Check first; wait, or ask |
| waiting | wait for a background run by its PID (`wait <pid>`), never with a `pgrep -f` loop: the loop matches itself and never ends |
| no `-k` on `tests/engine/test_engine_patches.py` | run that file whole, or not at all. A selection can set up `j2ft` after `j2env`, which removes the fake interpreter's variables and starts the real pip against the package index (`docs/ai/install-no-packages/ticket-R1-1.md`, review.md R1-1; still open) |
| what R1-1 means for the new test file | it imports only `FT`, `j2ft`, `sort_run` and `mock_mode` from `test_engine_patches`. It must not import `j2env`, `env_run` or any `p42_*` helper, and no made-up folder holds a `requirements.txt`. With `j2ft` as its only module fixture, the file may be run whole or with `-k` |
| `~/.j2` | must be as it was before and after every run: `ls -la ~/.j2 2>&1` before T1 and after each step, the same output each time. If it differs, stop and report; remove nothing |
| made-up runs only | pytest temp folders and the mock model. No network, no real model, no real run folder |
| test files | edit them with the editor tool only, never with `sed -i` or a script |
| names and paths | no person's name, login or home path in any file; write `~` (`tests/test_ownership.py`) |

## How failing-first is shown

1. T1 writes the new test file and runs it on the unchanged code. The red list is saved. The file stays untracked: a commit of red tests would break "every commit is green".
2. After T3 the same command is run again: all green.
3. T4 commits the file.

The two saved outputs go into `implementation.md`. The test to write and see red first is `test_audit_input_cut_the_prompt_names_what_was_cut_and_not_received` (AC-3).

Expected colours (not run in the design stage; T1 sees them):

| test in `tests/engine/test_audit_input_cut.py` | AC | 70908c5a | after T3 |
|---|---|---|---|
| `test_audit_input_cut_the_prompt_names_what_was_cut_and_not_received` | AC-3 | red | green |
| `test_audit_input_cut_under_the_limit_nothing_changes` (2 cases) | AC-1 | green | green |
| `test_audit_input_cut_whole_files_then_one_cut_file` | AC-2 | red | green |
| `test_audit_input_cut_each_cut_call_leaves_one_row_and_keeps_earlier_rows` | AC-4 | red | green |
| `test_audit_input_cut_one_event_and_one_warning` | AC-5 | red | green |
| `test_audit_input_cut_the_warning_names_ten_files_and_counts_the_rest` | AC-6 | red | green |
| `test_audit_input_cut_changes_no_verdict_and_adds_no_key` | AC-8 | green | green |
| `test_audit_input_cut_a_document_is_cut_at_the_limit_and_says_so` | AC-9 | red | green |
| `test_audit_input_cut_codes_own_check_reads_the_folder` | AC-10 | green | green |
| `test_audit_input_cut_one_audit_call` | AC-11 | green | green |
| `test_audit_input_cut_a_page_audit_is_as_before` | AC-12 | green | green |
| `test_audit_input_cut_item_check_files_go_first` | AC-15 | red | green |
| `test_audit_input_cut_a_changed_folder_gets_the_plain_cut` | AC-16 | red | green |
| `test_audit_input_cut_pack_files_edges` | AC-17 | red | green |
| `test_audit_input_cut_the_fallback_writes_all_four` (2 cases: a changed folder, a document) | AC-18 | red | green |
| `test_audit_input_cut_the_note_names_two_hundred_files_and_counts_the_rest` (review round 1) | AC-19 | red | green |
| `test_audit_input_cut_the_note_names_at_most_8000_characters_of_files` (review round 1) | AC-20 | red | green |
| `test_audit_input_cut_an_odd_shape_does_not_stop_a_cut_call` (2 cases; review round 1) | AC-21 | red | green |

## Steps

| step | goal | Impact | Effort |
|---|---|---|---|
| T1 | scratch folders, the vendor script's baseline, the new tests seen red | proof only | about 230 test lines, 1.5 h |
| T2 | the decision is recorded | the record the code cites | about 12 lines, 20 min |
| T3 | the patch: `j2.py` through `vendor_j2.py`, the record, the vendor test | high: the fix | about 75 code lines written twice, the derived record, 2 h |
| T4 | the tests are committed | proof | 15 min |
| T5 | renumber, only if D476 or P58 was taken | n/a | 20 min |
| T6 | the whole gate against main's baseline (the lead) | n/a | about 25 min of gate |

- [x] T1: Prepare, and see the new tests fail (no commit)
  - Files: `tests/engine/test_audit_input_cut.py` (new, untracked until T4)
  - Change:
    1. Confirm the branch and base: `rtk git status`, `rtk git log --oneline -1` shows 70908c5a. Note `ls -la ~/.j2 2>&1`.
    2. Scratch folders outside the repository, in the session's scratch folder (shell variables do not last between commands here, so use fixed paths; below they are written `$W`, `$J2SRC`, `$BEFORE`, `$AFTER`), and an extraction of the pin:
       ```
       PIN=ee659fb54aec75bf7f5139516791aee20a0474fa
       (cd .. && RTK_SKIP=1 git archive $PIN prototypes/j2) | tar -x --strip-components=2 -C "$J2SRC"
       ```
    3. The vendor script's baseline, before `vendor_j2.py` is touched. Neither command writes into the repository:
       ```
       scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --check > "$W/check_before.txt"; echo "exit $?" >> "$W/check_before.txt"
       scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --dest "$BEFORE"
       ```
       Expected: the first ends `exit 1` with `differs:` lines (it fails on main already; `j2.py` and `VENDORED.md` are named). The second writes the tree into the empty folder. Never `--dest` the checkout.
    4. Check the two anchors of T3 in J2's own file: `grep -c 'doc\[:SITE_LIMIT\], mock, max_tokens=1600)' "$J2SRC/j2.py"` gives 1, and `grep -n '    def _publish_out(self, text):' "$J2SRC/j2.py"` gives one line. `grep -n '_publish_out(self\|def _out_files\|def pack_files\|def _audit_text' scripts/vendor_j2.py` gives nothing. If not, stop and report.
    5. Write the test file. Its docstring starts `D476 (P58):` and says: made-up data only, no network, no model. Imports: `from test_engine_patches import FT, j2ft, sort_run, mock_mode  # noqa: F401`, plus `json`, `Path`, `pytest`. Helpers in the file:
       - `folder(run, files)`: writes `{name: text}` into `run._out_dir()`, sets `run.sites = [run._out_text()]`, replaces `run._conditions` with a function that returns `[]` (monkeypatch), returns the stored text.
       - `big()`: `{"a.md": "a" * 100_000, "b.py": "b" * 80_000, "c.py": "c" * 80_000, "d.py": "d" * 300}`; `small()`: two files of 300 characters.
       - `seen(run, monkeypatch)`: wraps `run.call` as `calls_of` does (tests/engine/test_engine_patches.py:3294-3297) but keeps `(fn, reply_format, task)`; the tests read the last `audit` entry.
       - `chk(type, target, expect=None)`: `{"type": ..., "target": ..., "expect": ...}`.
       - each test sets `run.goal` itself: `{"statement": "x", "done_when": [...], "item_checks": {...}}` or without `item_checks`.
    6. One test per row of the table above, asserting what spec.md says for its AC. Fixed details:
       - Sizes are block sizes: `len("--- b.py ---\n") + 80_000`. In F-big with no item check the part of `b.py` is `150_000 - (100_012 + 1 + 312 + 1)` = 49,674 characters.
       - AC-1 compares `task.endswith(":\n" + stored)` and that `"NOT ALL OF IT IS BELOW"` is not in the task; AC-3 compares its reply format with AC-1's by `==`.
       - AC-4 writes `input_cuts.json` with one builder row into the run folder before the first `_audit_doc`, and checks the file with `check_record` (imported as tests/library/test_lib_records.py does).
       - AC-8 runs the same replaced reply twice on two runs, once with `monkeypatch.setattr(j2ft, "SITE_LIMIT", 10**6)`, and compares `run.audits[-1]["results"]`, `all_pass` and the tally. It also asserts `j2ft.SITE_LIMIT == 150_000` before the change (NFR-2).
       - AC-9: `run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-100001-0a0a")`, a document type set with `_apply_output`, `run.sites = ["# T\n\n" + "x" * 160_000]`. If no document type can be set on a `j2ft` run, report it; do not import the `j2` fixture without saying so in `implementation.md`.
       - AC-12: a `j2ft.J2Run` with no `_apply_output` (a page), `run.sites = ["<html><body>" + "x" * 160_000 + "</body></html>"]`, `_audit_site`; asserts the sentence of j2.py:14607-14608, no `input_cut` event, no `input_cuts.json`.
       - AC-17 calls `j2ft.J2Run.pack_files` with tuples `(path, block, is_text)`.
  - Tests: `scripts/py -m pytest tests/engine/test_audit_input_cut.py > ~/Downloads/sutra-run-blockers-logs/b1_red.log 2>&1` (the owner's file for the red output; it is outside the repository and is never committed; `implementation.md` names it)
  - Done when: `b1_red.log` shows the 70908c5a column. A test expected red that is green does not show the bug: tighten it, or say in `implementation.md` why it is a guard. A test expected green that is red: stop and report. `~/.j2` is as noted
  - Size: about 230 lines, one new file
  - Covers: NFR-8 (AC-14); the proof for FR-1 to FR-9, FR-13 to FR-17

- [x] T2: The decision is recorded
  - Files and edit points:
    - `docs/DECISIONS.md`: append after D474 (ends at :3406) `## D476 — Audit is told what it did not receive: whole files, the item checks' files first, a note, a warning and a row for every cut (P58; D249 applies)` with the six bullets D474 has: Sources (the three beta runs of spec.md "Problem", by run id only; spec.md; the owner's answers of 2026-12-02), Decided (architecture.md "Approach" and D-3 in three or four sentences; the row's keys), Why, Rejected (architecture.md "Alternatives considered", and the dropped finding field), Known limits (an item whose file was not received stays not judged; a changed folder gets the plain cut; `_audit_site` and the builder prompts are as before; `_capped` still writes over rows of a reopened run when no Audit cut came first (not fixed here by the owner's decision: `docs/ai/audit-input-cut/ticket-capped-overwrite.md`; `_capped` is not touched); `prototypes/j2` has the same cut), Diagram (label "audit input cut is said (P58)", pill on band:DEPARTMENT RUNTIME).
    - `docs/diagram/decisions.json`: after the D474 entry (ends at :2281), `{"id": "D476", "label": "audit input cut is said (P58)", "anchor": "band:DEPARTMENT RUNTIME"}` in the file's own layout.
  - Tests: `scripts/py -m pytest tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py`
  - Done when: the command passes
  - Commit: `git add docs/DECISIONS.md docs/diagram/decisions.json`
    message: `D???: Audit is told what it did not receive; the decision`
  - Size: about 12 lines
  - Covers: NFR-5, NFR-7

- [x] T3: The patch (P58)
  - Files and edit points, in this order:
    1. `scripts/vendor_j2.py`:
       - :74, the comment on `Edit.patch`: "P1" .. "P58".
       - at the end of `J2_EDITS`, after the P57 edit (ends at :5322, before the `)` at :5323), a comment line `# P58 (D476): ...` and two edits:
         - `Edit("P58", "j2.py", old, new)` where `old` is J2's text from the line `        out = []` of `_out_text` through `        return "\n".join(out)`, the blank line, and `    def _publish_out(self, text):` with its newline (j2.py:12175-12187 here; the whole walk is in `old` because the `return` line alone occurs three times). `new` is: `        return "\n".join(b for _, b, _ in self._out_files())      # P58 (D476)`, a blank line, the three methods `_out_files`, `pack_files` (with `@staticmethod`) and `_audit_text` exactly as architecture.md "Interfaces" rules them, each docstring starting `P58 (D476):`, a blank line, then the `_publish_out` line. `_out_text`'s first four lines (the docstring and the main-file branch) are not in the edit.
         - `Edit("P58", "j2.py", old, new)` where `old` is `                      + doc[:SITE_LIMIT], mock, max_tokens=1600)` with its newline and `new` is `                      + self._audit_text(doc, crit), mock, max_tokens=1600)      # P58 (D476)` with its newline.
       - `PATCH_NOTES["P58"]`, after the P57 entry (:5372): `(D476, prompt-changing per D249, only when Audit's input is over the limit, which no golden scenario reaches)`, then in two or three sentences: what `_audit_doc` sends when the text is over `SITE_LIMIT`, the order, the note, the `input_cuts.json` row's keys (with `mode`: `packed` or `fallback`), the event and the warning, that `_out_text` now joins `_out_files`, and that the reply format, `SITE_LIMIT`, `_audit_site` and the builder prompts are unchanged.
       - The texts of the note, the event and the two warnings are the ones in architecture.md "Interfaces", word for word.
    2. Derive into the empty folder and look at the difference:
       ```
       scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --dest "$AFTER"
       diff "$BEFORE/sutra_app/engine/j2.py" "$AFTER/sutra_app/engine/j2.py" > "$W/j2_derived.diff"
       ```
       Exit 2 with `P58 expects its anchor ...` or `after all edits ...` is a mistake in step 1: fix it there. `j2_derived.diff` must show two places only: `_out_text` to `_publish_out`, and the one line in `_audit_doc`. No line of `_audit_site`, `_page_context`, `_doc_prompt`, `_capped` or the reply format (AC-12).
    3. `sutra_app/engine/j2.py`, by hand, the same lines (:12175-12187 and :14770). Prove it is the same text:
       ```
       grep '^[<>]' "$W/j2_derived.diff" > "$W/derived.txt"
       RTK_SKIP=1 git show HEAD:sutra-pro/sutra_app/engine/j2.py | diff - sutra_app/engine/j2.py | grep '^[<>]' > "$W/applied.txt"
       diff "$W/derived.txt" "$W/applied.txt"
       ```
       The last command prints nothing.
    4. `sutra_app/engine/VENDORED.md`, by hand:
       - First: `diff <(sed -n '/^## Patches/,/^## Files/p' "$BEFORE/sutra_app/engine/VENDORED.md") <(sed -n '/^## Patches/,/^## Files/p' sutra_app/engine/VENDORED.md)` prints nothing. If it prints anything, stop and report.
       - Replace the lines from `## Patches` to `## Files` with the same lines of `$AFTER/sutra_app/engine/VENDORED.md` (the P58 row and the shifted ranges). The same `diff` with `$AFTER` prints nothing.
       - Replace the `j2.py` file row (:61) with the same row of `$AFTER/sutra_app/engine/VENDORED.md`: it ends `...,P57,P58` and holds the hash the script derived. This is what main does since D474 (`docs/ai/install-no-packages/implementation.md`, deviation 1, accepted by the owner): the column holds the derived hash, not the hash of the file on disk. Do not put `shasum` of the file there. No other file row changes.
    5. `tests/engine/test_engine_vendor.py`:
       - :169, the test's name: `..._p1_to_p58_...`; its docstring (:191) gains `; P58 says every cut of Audit's input in the prompt, the chat and input_cuts.json, and sends whole files, the item checks' files first (D476)`.
       - :195: `range(1, 59)`.
       - :203: add the mark `"P58": ("j2.py", "def _audit_text")`.
  - What `--check` must show now:
    ```
    scripts/py scripts/vendor_j2.py --source "$J2SRC" --commit $PIN --check > "$W/check_after.txt"; echo "exit $?" >> "$W/check_after.txt"
    diff "$W/check_before.txt" "$W/check_after.txt"
    ```
    The `diff` prints nothing: the same files named, the same count, `exit 1`. A new problem is `exit 2`, a file not named before, or a higher count.
  - Tests, one command at a time:
    ```
    scripts/py -m pytest tests/engine/test_audit_input_cut.py > "$W/after_t3.txt" 2>&1
    scripts/py -m pytest tests/engine/test_audit_input_cut.py -k the_prompt_names_what_was_cut
    scripts/py -m pytest tests/engine/test_engine_vendor.py
    # Whole file only, never with -k (rule above, R1-1).
    scripts/py -m pytest tests/engine/test_engine_patches.py
    scripts/py -m pytest tests/engine/test_run_blockers.py tests/engine/test_plan_runs_documents.py
    scripts/py -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py tests/library/test_lib_records.py tests/test_ownership.py
    ```
  - Done when: `after_t3.txt` is all green; the vendor tests fail only where `main_baseline_70908c5a.txt` names them (the recorded-hash test is one), with no new name; the other commands give the results they give on 70908c5a (compare names with the baseline file, do not rerun main); both `diff` proofs print nothing; `rtk git status` shows no file under `tests/engine/golden/` or `sutra_app/library/`; `~/.j2` is as noted
  - Commit: `git add scripts/vendor_j2.py sutra_app/engine/j2.py sutra_app/engine/VENDORED.md tests/engine/test_engine_vendor.py`
    message: `D???: a cut of Audit's input is said in the prompt, the chat and input_cuts.json; whole files, the item checks' files first (P???)`
  - Size: about 75 lines in `j2.py`, the same in `vendor_j2.py`, 4 lines in the vendor test, the derived record
  - Covers: FR-1 to FR-9, FR-13 to FR-17, NFR-1 to NFR-4, NFR-6

- [x] T4: The tests are committed
  - Files: `tests/engine/test_audit_input_cut.py` (written in T1; changed since only if a step said why)
  - Change: none to code. Read the file once more against AC-1 to AC-6, AC-8 to AC-12, AC-14 to AC-18.
  - Tests: `scripts/py -m pytest tests/engine/test_audit_input_cut.py`, then `scripts/py -m pytest tests/test_ownership.py`
  - Done when: both pass; `rtk git status` shows only this file before the commit and a clean tree after it (the files of `docs/ai/audit-input-cut/` aside)
  - Commit: `git add tests/engine/test_audit_input_cut.py`
    message: `D???: tests for a cut of Audit's input (P???)`
  - Size: one file, about 230 lines
  - Covers: AC-1 to AC-6, AC-8 to AC-12, AC-14 to AC-18

- [ ] T5: Renumber, only when the lead says D476 or P58 was taken on `origin/main` (the lead fetches; the developer does not)
  - Files, every place the working numbers stand:
    - `scripts/vendor_j2.py`: :74, the comment line, the two `Edit("P58", ...)`, the `# P58 (D476)` marks and docstrings inside their `new` texts, `PATCH_NOTES["P58"]`
    - `sutra_app/engine/j2.py`: the same marks and docstrings (four `P58 (D476)` places)
    - `sutra_app/engine/VENDORED.md`: derived again as in T3 steps 2 and 4
    - `tests/engine/test_engine_vendor.py`: the test's name, docstring, `range`, the mark
    - `tests/engine/test_audit_input_cut.py`: the docstring
    - `docs/DECISIONS.md` (heading, Decided, Diagram), `docs/diagram/decisions.json` (id, label)
  - Tests: T3's commands again, and `scripts/py -m pytest tests/test_diagram_decisions.py`
  - Done when: `grep -rn "D476\|P58" scripts/vendor_j2.py sutra_app/engine/j2.py sutra_app/engine/VENDORED.md tests/engine docs/DECISIONS.md docs/diagram/decisions.json` shows no line of this change, and the tests are as after T3
  - Commit: the files above by name; message: `D???: renumbered to the free decision and patch numbers`
  - Covers: spec Q-6, Q-8

- [ ] T6: The whole gate, compared with main's baseline (run by the lead, not the developer; no commit)
  - Files: `docs/ai/audit-input-cut/implementation.md` (the developer's record, written before the gate: the two outputs of the new tests, the two `diff` proofs, `check_before.txt` against `check_after.txt`, every deviation, what was not verified)
  - Change: none to code.
    1. The lead makes sure no other pytest runs, then in the foreground: `caffeinate -i scripts/gate.sh > "$W/gate_after.log" 2>&1; echo "exit $?" >> "$W/gate_after.log"`
    2. Compare with `~/Downloads/sutra-run-blockers-logs/main_baseline_70908c5a.txt` (57 names: 49 failed, 8 errors; 14434 passed, 389 skipped; the log is beside it as `.log`) by failing test name and by error text, not by count:
       ```
       grep -E '^(FAILED|ERROR) ' "$W/gate_after.log" | sed 's/ - .*//' | sort > "$W/after.names"
       ```
       Pass: no name is in ours that is not in the baseline, and for each shared name the error text is the same kind. Expected: the same 57 names, and 17 more passes (15 tests, two of them with 2 cases). `test_every_recorded_vendored_hash_matches_the_file` stays red with other hash values. The gate ends non-zero because main does.
    3. No file under `tests/engine/golden/` changed. If a prompt or function golden test fails that the baseline does not name, it is a new problem to report, never a reason to re-record.
  - Done when: the comparison shows no new failing name, or each new one is named with its cause
  - Covers: AC-13; NFR-1 to NFR-7

## Risks

| risk | what to do |
|---|---|
| An anchor is not accepted by the script (held by an earlier edit, or J2's text at the pin differs from the lines here) | T1 step 4 and T3 step 2 show it; choose the nearest free text of J2's own, say so in `implementation.md` |
| The repository's patch table is not the script's | T3 step 4 stops before any edit to `VENDORED.md`; report it |
| A new test is green before the fix | T1 handles it; never ship a test that cannot fail |
| The moved walk changes `_out_text` for some folder | the whole `test_engine_patches.py`, `test_run_blockers.py` and `test_plan_runs_documents.py` in T3; a failure there that the baseline does not name is a stop |
| `_audit_doc` cannot run on a made-up `sort_run` (the rubric, the conditions) | T1 shows it on the unchanged code; build the run as `folder_run` does (tests/engine/test_run_blockers.py:855-880) |
| D476 or P58 is taken before the push | T5 |
| A parallel pytest gives false failures | one pytest at a time |

Rollback: `git revert` T4, T3 and T2 (and T5), newest first. Rows already written to a run's `input_cuts.json` stay valid.
