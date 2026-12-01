## Round 3  (2026-12-01, commit 91a81cf3; scope 971ebd7e and 971ebd7e..91a81cf3)
Verdict: Approve-ready. No P0 and no P1. Nothing of D468, D469, P51 or P52 is lost in the merge, the refused-work guard is main's but for one exception that is bounded in every run made here but R3-1's, and no failed real run can pass. Correct the PR draft (R3-2, R3-3) before it is used.

Paths are relative to `sutra-pro/`. Scratch copies only; each printed its own `j2.__file__`, with no J2_ variable set.

### Findings
| ID | Sev | File:line | Finding | Evidence | Suggested fix |
|---|---|---|---|---|---|
| R3-1 | P3 | j2.py:10891 (`_drop_identical`), :10604-10606 | The finding mark is closed only when the work is refused again by an editable rule. A rule of `NOT_EDITABLE` (over_budget, priority_refused, parked ...) does not write `refused_sig`, so the mark stays open and the same work goes to Priority and the validator at every audit that has the finding. Two lines that take turns never meet "twice in a row" | Run: two real runs, each refused for its checks without its finding; then 20 audits with both findings and no money left: 20 of 20 sent, no question. main: 0 of 20 (Identity each time). Work never refused before: 20 of 20 on main too, so it is main's own weakness for money refusals, reached by one more way. One line alone stops at the second over_budget (D246's question). The audit/cycle limits were not simulated | In the `right` branch set `ref["finding"] = True` when the work is sent on: one time for each refusal, whatever refuses it next |
| R3-2 | P3 doc | PR-draft.md:24 | "A conflict with a running workflow that later finishes stays D468's rule, refused until the Requester speaks" is true only when the work was left unbuilt (parked) meanwhile. Otherwise it registers when the workflow is done | Run, both ways (parked: refused `parked`; not parked: registered, which the branch's own `..._a_conflict_with_a_running_workflow_ends_when_it_is_done` asserts) | "once it was left unbuilt, ..." |
| R3-3 | P3 doc | PR-draft.md:16, :32, :33 | (a) "kept as its own commit so it can be split": 971ebd7e is D471/P55 too (chat line, the net's full stop, its tests) and goes with it. (b) "no independent review yet" ends with this round. (c) The desktop step: desktop.log (17:09, after the draft) has 134 passed, 1 skipped | Read; `git show --stat` | Name both commits; update both lines |
| R3-4 | P3 | j2.py:6732-6735 | A withdrawn finding, one failing row and an unmet necessary condition: a passing receipt turns `all_pass` from false to true while the condition is unmet (5076c9fc: false). It is the settled dispute's own rule, and not a Done: `workable` still names the condition | Run | None needed; or leave out the WITHDRAWN half when the audit's own value was false |
| R3-5 | P3 (not new) | j2.py:6728 | A passing receipt writes PASS over a TO_BE_CONFIRMED real-run row (main's line); new is only that `all_pass` follows it | Run here and on 5076c9fc for the row; main by reading | Other ticket |
| R3-6 | P3 test | j2.py:10892, :6734 | Survivors: `right` placed before `held` (equal in every state made here), WITHDRAWN read from extra issues only | Mutants | Optional |

### The six points
**1. Merge (5076c9fc).** Each side's added and removed lines against the base were compared with the merge, for j2.py, vendor_j2.py, the vendor, patches, library and record files, DECISIONS.md and decisions.json. Missing or altered: main's `_work_state` (restored in 6dc6c727), main's one `_real_run_items` line and ours (one merged line with both conditions, plus `_is_parked`), ours in `_stage_opts` (the mark), the vendor test's table, the "P1 .. P55" comment. Nothing else. Order D467 to D471 in both files. Derived from `ee659fb5`: 203 residual lines, byte for byte main's; VENDORED.md, j2_realization.py and j2_send.py equal; 25 `--check` problems as on main. The three resolutions hold; the fourth is as in R3-2. `test_engine_vendor.py` was resolved with Edit only. 971ebd7e: three Edits, replayed equal; its `_goal_done` line is right.

**2. 6dc6c727.** `_work_state` is main's text. Its readers are `_register` (stores) and `_drop_identical` (compares); `hold_bounces`, `_settle_holds`, parking and the repeat stop read neither. `_sig_finding` reads `audits[-1]` only. Turns, counted on runs with no workflow change: a toggling finding: sent 2 times in 8 audits (1 when it was there at the refusal); 25 seeds of 25 random audits (0 to 3 issues, ids F-3 to F-5 moving, four texts, verdicts mixed, two names, three check lists): the same work in the same state at most 2 times (main: 3, by its own batch rule). Parked work: the same as main, send for send. Two lines: R3-1. A finding renumbered is read by its id, so it can become the item of another finding than was meant: D470's rule for new work too (reading only). A D2 item already added is in `charter_items`, so it never opens the mark (reading only). Failing first on 5076c9fc: `p52_a_new_audit_alone` 2, `changes_nothing` 2, `was_there_already` 1; `makes_right` fails on b255deb1 and 971ebd7e. `p52_a_new_audit_alone` passes on b255deb1.

**3. 4142f206.** The formula is the audit's (rows, rubric, blocking conditions), or a settled dispute's when a finding is withdrawn. PASS_WITH_WARNING has `pass` true, so also a malformed-check pass; TO_BE_CONFIRMED and UNPAID have it false; `after_real_run` is no input. A failed row always gives false. No done or outcome path reads it: `workable`, `_real_run_open` and `_goal_done` read rows. `stage_audit` (run): a stage whose receipt failed said "pass" on 5076c9fc, says "fail" now. Other readers: STATE, page, wire, the dispute handoff (its own value). True over something unmet: R3-4 only.

**4. 39bf5fed.** No reader in `sutra_app` distinguishes the two words for an engine decision except `failure_signature`. The guard, run: failed receipt, then Audit's NEEDS_REVISION: one question on 91a81cf3, Adaptation on 5076c9fc, as described. After a failed receipt a PASS of Audit's is BLOCKED_BY_EVIDENCE. Labels: the page has "needs revision"; `failed` there reads `pass === false` as well. The two changed tests still pin one run, one row, `real_runs_done` False, no judge call and the outcome, and now `pass` False too.

**5. Edit only and commits.** Replayed from the transcript: 19 unique Edits on test_run_blockers.py and 4 on test_engine_patches.py turn 5076c9fc's files into 91a81cf3's exactly; fix-up 2's 3 likewise. Commits hold the stated files only, no trailer; `.enforcement/rtk-gate.jsonl` is not in any.

**6. PR draft.** False or overstated: R3-2, R3-3. Loose: the event golden's first differing line against main is the planner's +72/+3; the +190 is a later line; the golden itself differs by +192/+3 there (main: +120). True as checked: 30 failed, 14442 passed, 389 skipped at 91a81cf3 (gate log), the same 30 names as main's 13 files; six goldens, digest lines only; the two changed tests; `all_pass`; both named survivors.

### Mutants
30 in all, 26 killed (three of them 971ebd7e's: the chat line, the full stop, R2-3's old blocked lines), 4 survived: `not in left` and `_cover_conflict` with done (both already stated), and R3-6's two.

### Tests run (scratch copies)
- test_run_blockers: 224 passed. The p22/p31/p33/p46/p52/p55, vendor, diagram and ownership tests: the 3 vendor baseline failures.
- HEAD's tests on 5076c9fc, ca198ff7, 4142f206, 971ebd7e and b255deb1 (failing first). The full gate was not run.

### Not verified
Model, beta, desktop, browser, FAST or legacy runs; the five archives with FAIL (not opened); 138 of 187 on 0c4b9dfc (record only); the cherry-pick on b255deb1; R3-1 inside a whole run with cycle limits.

### Earlier findings
R2-1, R2-3, R2-4, R2-6: fixed (971ebd7e). R2-2: done. R2-5: own ticket. R1-8: partly open, as stated.

## Round 2  (2026-12-01, commit bdc108ae plus the uncommitted fix-up 1)
Verdict: Approve-ready. No P0 and no P1, no failed real run found hidden in any new run, and every mutant of R1-3 to R1-7 is killed (R1-8 was left). R2-1 is the owner's decision; R2-2 must happen before the pull request.

Paths are relative to `sutra-pro/`. Scratch runs printed the scratch copy's `j2.__file__`, with no J2_ variable set. Round 1 is below, unchanged but for three slips corrected in place (marked): 26 killed and 5 survived, and the two lines at 48e36779 (:11674, :11679; in the working tree :11675, :11680).

### Findings
| ID | Sev | File:line | Finding | Evidence | Suggested fix |
|---|---|---|---|---|---|
| R2-1 | P2 (not new, owner decides) | j2.py:7584-7585 (`_goal_done`) | The chat says "The Script is workable: every check passes." straight after "Ran for real: ... exited 1", and "Your script is ready." after it. It is false, and it is the last thing said about the app until the outcome | Confirmed by a run (app then website; app last) | `_goal_done` reads `_real_run_open()` before that line and leaves the line out, or says what is open |
| R2-2 | P2 process | tests/engine/test_run_blockers.py | 48e36779 (D470) was committed without its tests: the file is untracked. Fix-up 1's engine changes (`rehydrate.py`, `_reask`, the `workflows` key, D470's text) are uncommitted too | `git status`; `git show --stat 48e36779` | Commit both, by name. Not `.enforcement/rtk-gate.jsonl` |
| R2-3 | P3 test | j2.py:5868 | Nothing checks an earlier stage with both an open real run and a D433 blocked line: the mutant that drops the old blocked lines survives | Mutant survived p55 and p30; the code is right (scratch test: both are named) | One assert |
| R2-4 | P3 (new in bdc108ae) | j2.py:5660-5661 | The net now takes `_stage_blocked()` lines, which can end in ".", and adds one: "... Start a new run with it to finish.." (R4-3's rule is no "..") | Confirmed by a run (change with nothing to build) | `.rstrip(".")` before the final "." |
| R2-5 | P3 (not new) | j2.py:7580 and :5862-5863 | An earlier stage's item that is not built (not "blocked") leaves no line: `left` is filled only with blocked items. Sibling of R1-1, not about real runs | Confirmed on a made-up state (items 1 and 2 not built, real run passes: "Done:"); whether a whole run can get there was not run | Owner's decision; not for this change |
| R2-6 | P3 doc | docs/DECISIONS.md, D470 | "A follow-up puts an earlier stage's workflows aside" does not say that runs archived before keep the old behaviour (point 2) | By reading and by a run | One clause under Known limits |

### The six points
**1. R1-1 (bdc108ae).** 36 cases: exit 1, did not start, `expect` mismatch, not judged (budget), Audit's NEEDS_REVISION and a pass, each through `_goal_done`, `_stages_finished`, `_run_tpl_stage_end`, `_ship_outcome`, a change with nothing to build (through `_run`) and `_deeds_finished`. Every failing case is "Done with open items" and names W-1 once, every passing one is "Done:". Also right: never started, sent back to the build, last stage (gate ship, gate drop, template), the funding question answered "continue", a send deed after the app, a last stage whose own real run fails too (each named once), a follow-up and a follow-up of it.
- An app before a send does not occur: `stages` is documents, sends, pages and apps (j2.py:5765, :4142). If that order ever changes, a follow-up of such a chain keeps naming the app's old failure after a pass, as `stage_i` is the send's (seen on a made-up state).
- Separable: cherry-picked on 39db531e here. Conflicts in exactly four files: DECISIONS.md, vendor_j2.py (the notes row), VENDORED.md, test_engine_vendor.py. j2.py, decisions.json and test_engine_patches.py merge. D471/P55 only, VENDORED.md derived, table P1 to P55 without P52, P53 and P54: `test_engine_vendor` (now run), all of `test_engine_patches`, `test_diagram_decisions` and `test_ownership` pass but the 3 vendor baseline failures; j2.py's residual is main's 203 lines.
- The two old wordings. "not every done-when item is built." is only the opening; the failed run is in the same sentence, so it does not hide it. "is workable: every check passes" does mislead: R2-1.

**2. R1-2.** Both follow-up cases are whole mock runs and are killed with the `_chain` line off, with the ids not stored, or with other ids stored. The app's own failure is still said, by its stage, once, also in a second follow-up.
- Archives without `workflows`: unchanged. A failing app row: fails closed (the website's item 3 is blocked and the follow-up pauses; run). A passing app row: fails open (it stands for a website item decided by a real run whose own workflow failed, [True, True, True]; run), as before. Only an item of the same number decided by a real run is affected. By reading: between two app stages a later pass on the same number would also hide the older failure. A run made with D471 but without this change names the app twice (by reading).
- Receipts filter, on a real rehydrated run (52 rows): 31 kept, equal to what J2 holds in the run that made them; 21 dropped (20 rows with no check, 1 `real_run`). receipts.jsonl is copied byte for byte, and `_real_rows` reads the file, never `run.receipts`, so no real-run receipt is lost and a failing row still decides (single app, rehydrated: `_real_run_open` names it). Mutants: no filter, `atom` only, and nothing kept are all killed.

**3. R1-3 to R1-7.** All nine mutants are killed by the new tests, which go through the engine (`_real_run_once`, `_turn_audit`, `_identity_audit`, `_register`, `_drop_stages`) and assert results, not copies of the line. R1-7's heading list is no product bug: the loop stops at the first heading that fails (`break`, :11675) and a later pass cannot override it.

**4.** R1-9: fixed; four mutants killed. R1-10: removed, Q-4 pinned in row, outcome line and gate (each killed by `p54_run_receipt_not_passing` and others). R1-11: done. R1-12: the three spaces are back.

**5. Edit only.** Read by script. 5 Edits on test_engine_patches.py and 5 on test_engine_vendor.py (unique calls), replayed on 48e36779, give both files exactly; the 11 on test_run_blockers.py undone from the file give one of 1236 lines, as before the round. File times equal the last Edit. Bash writes under `tests/` go to the scratch copy only. bdc108ae: 7 files, added by name, no trailer, own identity.

**6.** No golden, agent file, template or artifact differs from 48e36779. No keyword rule, phrase pattern or stop word is added (`_reask`'s is code's own text). Derived from `git archive ee659fb5`: j2.py's 203 residual lines are the same as at 0c4b9dfc, j2_realization.py, j2_send.py and VENDORED.md equal. D471 is in DECISIONS.md and decisions.json. Ownership and diagram tests pass; `git diff --check` is clean.

### Mutants
32 in all, 31 killed, 1 survived (R2-3). R1-1 eight (seven killed: the archive line, the saved file, named once, the net's two halves, "did not pass" only, "has not run" only), R1-2 eight (four on the ids, four on the follow-up's restore), R1-3 1, R1-4 1, R1-5 1, R1-6 3, R1-7 3, R1-9 four, Q-4 three.

### Spec coverage
| Requirement | Covered by | Status |
|---|---|---|
| FR-4 d, FR-22, FR-64, FR-65, FR-71, FR-80 (round 1's gaps) | the new tests | met |
| FR-60 to FR-72 across stages | bdc108ae, the `workflows` key | met for new runs |
| the rest | as in round 1 | met |

### Tests run (scratch copies)
- `test_run_blockers`, `test_engine_rehydrate_chain`, `test_engine_rehydrate`, `test_rehydrate_any_output`, `test_engine_vendor`, `test_engine_prompts`, `test_engine_fn_golden`, `test_ownership`, `test_diagram_decisions`, `test_run_budget`: 8 failed, all 8 in the baseline (vendor 3, prompts 3, fn_golden 2).
- The cherry-pick: `test_engine_vendor`, `test_diagram_decisions`, `test_ownership`, `test_engine_patches`: the 3 vendor baseline failures only.
- 58 scratch tests of mine: all pass; `test_run_blockers` alone: 197 passed. The full gate was not run again.

### Not verified
- No model run, beta, desktop, browser, FAST or legacy run.
- The app stage in whole-chain tests is registered by the test; a live Adaptation's chain was not seen.
- R2-5 in a whole run; D471 with D470's branch rebased on 39db531e.

### Earlier findings
R1-1: fixed (its chat line is R2-1). R1-2: fixed for new runs. R1-3 to R1-7: fixed. R1-8: open, left as told. R1-9 to R1-12: fixed.

## Round 1  (2026-12-01, working tree on 0c4b9dfc, uncommitted)
Verdict: Changes requested. No P0 and no P1. The engine code does what the spec asks in every case that was run; what is asked for is tests on the bug 4 path (R1-3 to R1-7) and an owner's decision on R1-1 and R1-2.

Paths are relative to `sutra-pro/`. "Mutant" means one change made in a scratch copy of `sutra_app/engine/j2.py`, one at a time. All scratch runs printed the scratch copy's `j2.__file__`.

### Findings
| ID | Sev | File:line | Finding | Evidence | Suggested fix |
|---|---|---|---|---|---|
| R1-1 | P2 (not new, owner decides) | j2.py:7580-7585 (`_goal_done`), :5855 (`_next_stage`), :6486 (`_real_run_open`) | A failed receipt is hidden when the stage it belongs to is not the last. Stages PRD, app, website: the app's real run exits 1; `_real_run_next` calls `_goal_done`, which goes straight to `_next_stage`; `_begin_stage` empties `self.workflows`; at the end `_real_run_open()` is [] and the outcome is "Done: the site is workable." | Confirmed by a run. The same made-up run on a copy of 0c4b9dfc gives the same "Done:", so this diff did not cause it. A chain whose app is the last stage (Pulse) is not affected | In `_next_stage`, keep `_real_run_open()` with the archived `blocked` lines, which `_stage_blocked` already puts in the outcome. One line and one test |
| R1-2 | P2 | j2.py:6338 (`mine`), rehydrate.py:275-277 (`past`) | In a follow-up of a chain with two stages that are not documents, the earlier app stage's workflows are restored as current, so its rows decide the last stage's items. `_real_rows` and D470 say they are not read. Made-up: app one's item 2 failed (W-5), the last stage's item 2 passes its own test: the gate says BLOCKED_BY_EVIDENCE "the latest real run that checks it (W-5) did not pass". Old code: no such block at the gate, though `_real_run_open` already named W-5 | Confirmed by a run of `rehydrate._chain` (current is W-5 and W-9) and of the gate on that state. The state was put together by hand, not by a whole rehydrated run. It fails closed here. Not run: an earlier stage's passing row standing for a last-stage item whose own workflow failed | Put the earlier stages' workflows aside in `_chain` for page and folder stages too, or store the stage on the row. Otherwise correct the docstring and D470 |
| R1-3 | P2 test | j2.py:6572 | Nothing checks that a passing receipt leaves a failing own-check row alone in `_real_run_once`. With the `p or` removed, the receipt writes PASS over the row. FR-64's central rule | Mutant survived. A four-line test kills it, and passes on the real code | Add it: own test fails, `_real_run_once` with a passing run, row still not passed |
| R1-4 | P2 test | j2.py:13639 (`_turn_audit`); test_run_blockers.py:802 (`audited`) | The helper `audited` copies the production line that sets `after_real_run`, so the line itself is not tested for own-check items. With `own=True` a failing own-check item leaves `workable` and the real run starts over a failing test (FR-65) | Mutant survived. A test through `_turn_audit` kills it | Add one test that calls `_turn_audit` |
| R1-5 | P2 test | j2.py:11679 (`pend`; corrected in round 2, at 48e36779) | FR-71: a replacement's real run on an own-check item starts by itself. Without `not in pend` the item stays blocked by the older receipt and the replacement never runs. Only the real-run-item form is tested | Mutant survived. A test (W-2 fails, W-3 replaces it, runs and the run is Done) kills it | Add it |
| R1-6 | P2 test | j2.py:10407, :10406 | D2: the latest audit is not pinned (reading every audit, or only the first, survives), and neither is "not an item the Requester dropped" (`charter_items`) | Three mutants survived. Two small tests kill them | Add both |
| R1-7 | P2 test | j2.py:11584, :11674 (break; corrected in round 2, at 48e36779), :6115 | Three more that matter: `_blocked_items` masking own-check items (FR-65); a list of headings where only the last one counts, which turns a genuine failure into a pass (FR-4 d); `_drop_stages` accepting the running stage (FR-22). In the existing test the running stage is the PRD, which later stages need, so it is refused for that reason | Three mutants survived. The first is killed by a scratch test; the other two rest on the mutant and on reading | Add: a list with the failing heading first; a running stage nothing needs |
| R1-8 | P3 test | j2.py:6338, :10382, :10404 | Less important survivors: rows of workflows that are not done ignored; a done workflow named in `_cover_conflict` (the message only); D2's `p not in planned` and own-check conditions; `after_real_run` cleared for all; the prefix rule with two prefixes (no template has that) | Mutants survived | Optional |
| R1-9 | P3 | j2.py:6042-6043, :6017 | When every requested stage is refused at the funding question, the question is asked again with "I couldn't tell which option you chose", and `decisions[-1].unclear` is set. The choice was clear. The reason is said one line above | By reading, not run | Other opening words there |
| R1-10 | P3 | j2.py:6361 | `_receipt_decides(self, t)` always returns True and does not use `t`; four callers and one test keep the other answer of Q-4 alive. Q-4 is settled | By reading | Remove it, or keep it knowingly |
| R1-11 | P3 | docs/ai/analysis.md:147-152; implementation.md | analysis.md gives line numbers of 0c4b9dfc, "sends by detect_deeds" and "P1..P51 now", all out of date after this change. implementation.md's gate numbers (36 failed) are from the run in which the Mac slept; the later gate (30 failed, 14215 passed) is not in it | By reading | Update both |
| R1-12 | P3 | test_run_blockers.py:1078, test_engine_patches.py:1472, test_engine_vendor.py:199 | Three lost spaces (`mid =dict`, a comment, `"P46":(`): the Edit tool trims a new string that ends in a space | Confirmed by the replay (point 4) | Cosmetic |

### The five focus points
**1. Goldens.** Both engines were run through the recorder's own child process and the full prompt texts compared.

| file | changed lines | bug | the text |
|---|---|---|---|
| prompts_brewlab_fixes0, _fixes1, _realization, _template_library, _agent_answer | one digest each: call 0, Identity, system prompt | 1 (FR-12) | one insertion of 762 characters, the same in all five |
| fn_atoms_brewlab | two digests: the two intake calls, system prompt | 1 (FR-12) | the same text: `157445325a34da8c` is the longer form of `157445325a34`, as the old `dd682ce47300ea15` is of `dd682ce47300` |

- The insertion, after "can show": `; behavior-steps: target is a list of 1 to 8 steps, each starting with one of set, click, ...; element-count: target is one id or class; expect is the exact count, a number of 0 or more; facts-present: ...; file-exists: ...; grep-count: ...; named-test: target is one of page-parses, links-resolve, form-has-submit; tap-targets: target is one id or class; expect is the minimum size in px`. Nothing was deleted or replaced.
- Call counts (28, 29, 23, 24, 24; fn_atoms 29), outcomes, spend, site, sections, workflows and every other prompt are equal. The old goldens match the old engine and the new ones the new engine.
- `prd` and `design_docs` (untouched, red at base): the new prompts differ from the old engine's by the same kind of insertion only (435 characters; `design_docs` also the 762 one), with equal calls and fields.
- No unexplained line. Bugs 2, 3 and 4 change no golden.

**2. The four repeat-stop tests.** The asserts still test the same thing. Ten mutants were run over all `p22` tests on the old code with the old tests and on the new code with the new tests; both columns are the same.

| mutant | the same rejection | beside new work | a different one between | renamed |
|---|---|---|---|---|
| repeat never set | fails | fails | - | fails |
| repeat set at the first refusal | fails | - | fails | fails |
| compared by words | - | - | - | fails |
| compared by name | - | - | - | fails |
| memory accumulates | - | - | fails | - |
| only when nothing registered | - | fails | - | - |
| the stop asks nobody | fails | fails | - | fails |
| the fixture's workflow no longer refused | fails | fails | fails | fails |

Two mutants (the key without item numbers; no reset after the stop) survive on both sides, so that gap is not new. Lost for done workflows: the wording "it is done and can't be superseded", and that such a refusal, repeated, stops the cycle. Both are gone on purpose. `test_p22_a_done_workflow_...does_not_stop_the_real_run` and `test_p54_run_registers_over_a_done_workflow` pin the new rule (13 tests fail when a done workflow blocks again).

**3. Rows of earlier stages.** Within one process the filter hides no receipt of the current stage. Made-up chain PRD, HLD, LLD, app (and the same with a website stage removed by `_drop_stages` before the real run): an earlier stage's passing row for the same item number before and after the app's failing row, a passing row of an unknown workflow, and a passing row with no workflow field. The item is BLOCKED_BY_EVIDENCE, `_real_run_open` names W-1, and the outcome is "Done with open items".
- Removed stages: rows are matched by workflow id, not by stage index. `_drop_stages` takes out later stages only, so `stage_i` does not move.
- No stage field on old rows: none is read. Ids are unique in a run (`_next_wf_id` looks at all workflows). A send's or a milestone email's id can equal another one's (j2.py:6269, :6727), but those have no real run.
- Repeated stages: `stages` has no duplicates. Failed workflow with a failed row: still counts (run). Unjudged: fails the item (tests). Never ran: pending.
- Follow-up of one stage, or of a chain whose only app is last: the rows are found.
- Two cases are not right: R1-1 (hidden; also in the old code) and R1-2 (an earlier stage's row is read in a follow-up).

**4. Edit tool only.** The transcript was read by script only. The unique Edit and Write calls on the three test files (20 Edits and 1 Write on test_run_blockers.py, 9 Edits on test_engine_patches.py, 4 on test_engine_vendor.py), replayed on 0c4b9dfc with trailing spaces trimmed as the tool does, give all three files byte for byte. File times equal the last Edit of each. So no test file was changed another way. Generated: five prompt goldens by `record_engine_golden.py --engine --out-dir tests/engine/golden`; `fn_atoms_brewlab.json` by `record_fn_golden.py` into scratch, then `cp`. The helper scripts (`mk.py` with `t1.py` and so on) name engine files as their targets. Other agents' transcripts were not opened; the replay makes that unnecessary for these files.

**5. Mutants, bug 4 and D2.**

| mutant | result | by |
|---|---|---|
| latest receipt to `any()` | killed (7) | later_failure_is_not_hidden, later_run_not_judged, copied_rows |
| latest to first | killed (8) | the same |
| Q-4 off (a failed receipt leaves an own-check item) | killed (7) | receipt_not_passing |
| gate ignores the receipt | killed (7) | receipt_not_passing |
| receipt instead of own check, at the gate | killed (1) | own_check_failing |
| receipt instead of own check, in the row write | SURVIVED | R1-3 |
| failed receipt not written to the own-check row | killed (5) | receipt_not_passing |
| nonzero exit passes | killed (6) | receipt_not_passing[exit 1] |
| did not start passes | killed (2) | receipt_not_passing, copied_rows |
| Audit's verdict ignored | killed (8) | receipt_not_passing |
| no finding passes: in the row; in the judge | killed (1); killed (1) | copied_rows; receipt_not_passing[no finding] |
| `expect` mismatch passes; not looked at | killed (1); killed (4) | receipt_not_passing[expect]; test_p46, test_p49 |
| unjudged budget stop passes; its verdicts not written | killed (2); killed (2) | [unjudged], later_run_not_judged |
| running workflow's item allowed | killed (1) | running_held_own_covers |
| done still blocks: `cover_now`; `_cover_conflict` | killed (13); SURVIVED (message only, R1-8) | registers_over_a_done_workflow |
| stage filter removed; past workflows too | killed (1); killed (1) | earlier_stages_rows |
| stage filter inverted | killed (failures and an endless rerun; I ended it) | p54_run, p31/p46 |
| stage filter: done workflows only | SURVIVED (R1-8) | |
| `_real_run_once` writes another item's row | killed (2) | writes_only_its_own_rows |
| same id reruns | killed (failures and an endless rerun; I ended it) | p54_run, p31/p46 |
| pending real run hides a failing own check: `_real_run_items` | killed (1) | own_check_failing |
| the same: `_turn_audit`; `_blocked_items` | SURVIVED; SURVIVED | R1-4; R1-7 |
| the same: `_open_items`; `_real_run_pending` | killed (1); killed (1) | own_check_failing; registers_over_done |
| an older receipt ends pending; status not looked at | killed (1); killed (1) | later_pass_wins; a_failed_workflow |
| gate does not wait for the run to come | SURVIVED | R1-5 |
| malformed check skips the receipt | killed (1) | never_a_warning_pass |
| P33 judging skipped (PASS for all; no verdicts) | killed (4); killed (4) | receipt_not_passing |
| own-check sentence not in Audit's prompt | killed (1) | run_prompts |
| `_own_check` always false; None counts as own | killed (11); killed (9) | own_check_failing; test_p46, test_p51 |
| `_real_run_open` empty; no "has not run" line | killed (13); killed (7) | receipt_not_passing; test_p46 |
| `after_real_run` cleared for all; never cleared | SURVIVED (R1-8); killed (1) | test_p30 |
| D2: PASS_WITH_WARNING; PASS; blank criterion qualifies | killed, all three | nothing_qualifies_or_two |
| D2: more than one finding | killed (2) | nothing_qualifies_or_two |
| D2: an audit that is not the latest; the first audit | SURVIVED; SURVIVED | R1-6 |
| D2: `fixes` ignored | killed (2) | nothing_qualifies_or_two |
| D2: item added though the proposal does not register | killed (3) | bad_folder_expect_secret_host |
| D2: added twice (item text again); a dropped item's text | killed (2); SURVIVED | never_added_twice; R1-6 |
| D2: covered own-check item kept in checks | killed (1) | message_229 |
| D2: item not built qualifies | killed (1) | own_number_is_not_taken_over |
| D2: `planned` not looked at; own check not required | SURVIVED; SURVIVED (R1-8) | |
| D2: check not recorded; not saved; no chat line | killed, all three | message_229 |
| D2: number clash (`finding_items`, `_owned_items`, `_flag_unpaid`, F-number reused) | killed, all four | same_number_as_the_finding, message_229 |

Bugs 1 to 3, 31 mutants: 26 killed and 5 survived (corrected in round 2; it said 25). Survived: last heading decides and running stage removable (R1-7); two prefixes (R1-8); the dollar guard in `_removable` and the reset of `plan_sends` (other code already guards both).

### Other checks
- Bug 1: a repaired check that fails never becomes a warning, and an exception keeps the block (mutants killed). `target_ok` and `repaired_checks` were run on odd shapes (lists, objects, NaN, infinity, None, a null byte): nothing raised.
- Bug 2: refusals, the fixpoint and the fail-closed path are tested. On a second charter attempt no `drop_stages` is asked for or read (run).
- Bug 3: no live path reads the brief for a send. NFR-2: no keyword list, phrase pattern or stop word is added; `THEN_ON` is code's own text and `loose_heading` is the old expression, moved.
- Vendoring: derived into an empty folder from `git archive ee659fb5`. `j2.py` differs from the derivation by the same 203 lines as on 0c4b9dfc. `j2_realization.py`, `j2_send.py` and `VENDORED.md` equal it. `prototypes/j2` is untouched.
- D470 is in DECISIONS.md and decisions.json; the number is provisional and the spec says so. Ownership and diagram tests pass. `.enforcement/rtk-gate.jsonl` is untracked and must not be committed.

### Spec coverage
| Requirement | Covered by | Status |
|---|---|---|
| FR-1 to FR-16 (FR-6 cut) | `p54_check_*` | met; test gap FR-4 d (R1-7) |
| FR-20 to FR-39 | `p54_stage_*` | met; test gap FR-22 (R1-7) |
| FR-50 to FR-57 | `p54_send_*` | met |
| FR-60 to FR-72 | `p54_run_*` | met in one stage; R1-1 and R1-2 across stages; test gaps FR-64, 65, 71 |
| FR-80 to FR-85 | `p54_item_*` | met; test gap FR-80 (R1-6) |
| NFR-1 to NFR-6 | goldens, vendor, ownership | met |

### Tests run
- `tests/engine/test_run_blockers.py` on the copy: 187 passed.
- `test_engine_vendor`, `test_engine_fn_golden`, `test_engine_prompts`, `test_engine_rehydrate_chain`, `test_run_budget`, `test_ownership`, `test_diagram_decisions` on the copy: 8 failed, all 8 in the baseline list (vendor 3, fn_golden 2, prompts 3).
- `test_engine_patches.py -k p22`: all pass, old and new, before the mutants.
- The full gate was not run again (the user's run: 30 failed, 14215 passed, the baseline's 30).

### Not verified
- No model run, beta install or live check: how a live Identity fills `drop_stages` and a live planner `sends` is unknown.
- 138 of 187 failing on old code was taken as given, not counted again.
- R1-1 and R1-2 were made up from fixtures, not from a whole scripted chain.
- Legacy flow scripts, FAST, desktop and browser tests were not run.

### Earlier findings
None (first round).
