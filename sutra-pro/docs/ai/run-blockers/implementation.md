# Implementation: run blockers (D470, P54)

Branch fix/run-blockers on 0c4b9dfc. This text is of the first build; the user then committed it as 48e36779. Fix-up 1 is at the end. Paths are relative to `sutra-pro/`.

## T0, before any change
| part | result |
|---|---|
| (a) baseline, plan commands | `test_engine_patches`, `test_engine_host`, `test_run_budget`, `test_engine_rehydrate_chain`: all pass. `test_engine_vendor`: 3 red (`test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`). `test_engine_prompts`: 3 red (`[prd]`, `[design_docs]`, `test_recorder_writes_checks_and_refuses_without_a_source`) |
| (a) FAST, `scripts/engine_gate.sh` | red at baseline: the flow script stops at `docs_chain` after 9 ok lines; the change and realization scripts pass. The spec did not know this. As FAST stops so early, a scratch copy of the flow script that catches each test on its own was used beside it: 305 ok at baseline and a fixed list of failures (the PRD template's eleven sections, D457, and the agent document types) |
| (a) full gate (`scripts/gate.sh`) at 0c4b9dfc, in a scratch clone | 30 failed, 14027 passed, 389 skipped. The spec's six are among the 30; the other 24 are listed under "Final results" |
| (b) regeneration hazard | confirmed. Source: `git archive ee659fb54aec75bf7f5139516791aee20a0474fa prototypes/j2 \| tar -x --strip-components=2` (tree `ddc9a7875b4e4d0d2d6af1d8f8764e1f0ddd2d37`; the commit is in the local object store; HEAD's own `prototypes/j2` is another tree, `375db07f`). `--check` gives 25 problems. 7 differ: artifacts/types.json, conditions/prd.json, j2.py, j2_artifacts.py, templates/prd/{builder.md,generic.json,intake.md}. 18 "not in the J2 snapshot": conditions/agent_{hld,lld,prd}.json and five files each in templates/agent_{hld,lld,prd}. `write()` unlinks everything in the managed folders that is not in the derivation, so a run with the checkout as `--dest` deletes those 18 and undoes the 7. VENDORED.md equals its derivation |
| (c) `prd` and `design_docs` | not bug 1. `prd`: nothing is built and no audit exists: the validator rejects the mock proposal "Stories section" ("it names no section of the PRD") twice. The PRD template has eleven sections since 727a8d98 (D457); the mock planner still proposes the old ones. `design_docs` ends Done; it differs because the eleven-section PRD makes more workflows (84 calls, golden 73). The item check gate takes no part in either |

Nothing of (b) or (c) contradicts the architecture, so the work went on.

## Per step
The tests are in one new file, `tests/engine/test_run_blockers.py` (names `test_p54_check_`, `_stage_`, `_send_`, `_run_`, `_item_`), not at the end of `test_engine_patches.py`. They were run against a scratch clone of 0c4b9dfc before the code was written.

| step | what changed | old code (failing first) |
|---|---|---|
| T1 to T3 | `TARGET_NEEDS`, `target_ok`, `loose_heading`, `repaired_checks`; the gate, `_target_warning`, `_run_item_check`; `_target_rules` in the intake format, `_item_checks_from`, `_stamp_check` | 76 red: no such functions; BLOCKED_BY_EVIDENCE where a pass or a warning is expected (beta shape: `ids-unique` / "Requirements" with R1 and R2); evidence names "Requirements1"; `test-passed` with [] raises; charter accepted at once; the scripted chain pauses with `limit`. Guards green: valid but wrong targets, facts, "Cross section", "menu.html", no check twice, a wrong heading still pauses |
| T4, T5 | `_removable`, `_stage_fmt`, `_stage_needs`, `_drop_stages`, `_hear_stages`, `_stage_opts`, `THEN_ON`; `_stage_decision`, `_identity_intake`, `_identity_hears_requester`, `_identity_limit`, `_auto_reuse_pick`, `_write_doc`; `rehydrate.py` | 20 red: the stage is still listed or sent; `['prd', 'lld', 'send_email']` where the HLD must be refused; items dropped with a stage-only answer; no "Still to be made" line; no field in the prompt; wrong file prefix; auto-reuse brings it back. Guards green: picks, option text, Decide for me, dollars, prompts without later stages |
| T6 | `sends` in the planner's format and type text, `deliverable_mocks(sends=)`, `_deliverables`, `_plan_stages` | 13 red: `['prd', 'hld', 'send_slack_message']` for "Don't send Slack messages"; the brief's words are read; explicit and revised `sends` ignored; template paths |
| T7, T8 | `_real_rows`, `_real_run_receipt`, `_own_check`, `_receipt_decides`, `_real_run_items(own=)`, `_real_run_open`, `_real_run_once`, the gate's receipt rule, `_register`, `_cover_conflict`, `_judge_real_run`, `_real_run_note`; `real_run_item_ok` removed | 23 red: the 223-to-244 replay is refused ("it is done and can't be superseded"); a later failure is hidden (gate says PASS, `_real_run_open` is empty); W-2's run not started (no `after_real_run`); the other run's row overwritten; no sentence in the prompts. Guards green: running, held, registered, own covers, once per id, no answer, never a warning pass |
| T9 | D470 in DECISIONS.md and decisions.json, PATCH_NOTES row, VENDORED.md copied from a derivation | |
| T10 | `_real_run_finding`, `_item_from_finding`, `finding_items`, `_owned_items`, `_flag_unpaid` | 6 red: refused ("it is done ...", "real_run checks is empty"). Guards green: nothing qualifies, two findings, bad folder, expect, secret, host |
| T11 | five goldens re-recorded (brewlab_fixes0, brewlab_fixes1, realization, template_library, agent_answer). In each exactly one digest changed: the system prompt of call 0 (Identity's intake format); calls, outcome and spend are unchanged. The text differs only by the target sentences. `prd` and `design_docs` untouched. A second prompt golden the plan did not name, `fn_atoms_brewlab.json` (green before), holds the same intake digest: the full gate showed it, two digests re-recorded; the old engine's recording equals the old file. `run_events.jsonl` was red before and is untouched | |
| T12 | `git fetch origin`: origin/main is 0c4b9dfc, no merge needed. D467/P51/E35 are the newest on main. D468/P52 and D469/P53 belong to other tickets and are not on main, so D470/P54 stay | |

After T1-T3, T4-T5, T6 and T7-T10 each: `test_run_blockers`, `test_engine_patches`, `test_engine_host`, `test_run_budget`, `test_engine_rehydrate_chain`, `test_engine_vendor`, `test_agent_docs`, `scripts/engine_gate.sh`, and the scratch flow run: only the three vendor tests red, FAST as at baseline, 305 flow tests ok with the same failures. DERIVE after every engine edit: j2.py's hunks against the derivation are the baseline's 203 lines, `j2_realization.py` and `j2_send.py` equal, 25 `--check` problems.

## Existing tests changed (Edit tool)
| test | why |
|---|---|
| `test_p22_a_done_workflow_...` | split, as the spec says: done now registers; the refusal and the repeat use a running workflow |
| `test_p22_the_same_rejection_...`, `..._beside_new_work_...`, `..._a_different_rejection_...`, `..._renamed_proposal_...` | not foreseen by the spec ("kept as they are"): they made their refusal with a done workflow. It is now a running one; no assert changed |
| three `real_run_item_ok` asserts (P33, P33, P46) | read from the row, as planned |
| `test_p46_the_deliverables_planners_unreadable_replies_are_kept` | its stand-in for `deliverable_mocks` takes the new keyword; no assert changed |
| `test_engine_vendor.py` | patch table P1 to P54 without P52, P53; one mark |

## Deviations
| what | why |
|---|---|
| tests in a new file | the plan's file is 312 KB; a new file needs no edit of it |
| `_real_run_receipt`, not `_receipt` | the class already has a `_receipt` method |
| `_real_rows` reads only the rows of this stage's workflows | receipts.jsonl is the whole run's and item numbers start again with each stage: an earlier stage's row would decide a later stage's item (a test failed first) |
| `_owned_items` skips only items made from a finding (`finding_items`, in memory), not every real-run item | an existing test pins that a fix of a real-run item's own finding owns it. A follow-up loses the memory, which is only read while a workflow is built |
| no `stop_here`; `then_on` is the constant `THEN_ON` | FR-32 as cut |
| after a removal, Identity's words about it are replaced by one message of code's own, posted at once | the next branch (drop, ask again) would overwrite or lose a reply field |
| a typed "stop the whole run" together with a removal is still obeyed | the shorter list is for the question asked again only |
| T1-T3, T4-T5 and T7, T8, T10 were gated together | their tests were each run on old code first |
| a change request's "Still to be made" line is not repeated on a second intake attempt | one line per answer |
| after a run the budget stopped before Audit read it, the item is not pending at a new audit (it fails there, AC-62); the judging after a raise still happens (the budget stop takes the same turn again) | as the spec says; the old code kept it pending |

## Known gaps and not verified
- No model run, no beta install, no `live_smoke.py`. How well a live Identity fills `drop_stages` and a live planner `sends` is not known.
- `prd`, `design_docs` and the legacy document and send blocks were red before and stay red, so the changed document prompts are covered by the new tests only.
- FAST (`engine_gate.sh`) cannot pass on this base (`docs_chain`).
- One run of `test_p54_check_chain_has_no_limit_pause[c2]` failed once while the code of step 3 was being written, beside another failing test, and has not failed since (more than 20 runs); the cause was not found.
- The plan's `SUTRA_SLOW=1` run of all of tests/engine was done for `test_engine_legacy.py` only.
- After the last engine edit (`_real_rows`) FAST was not run by itself again; `test_flow_script_fast_passes` (SUTRA_SLOW) ran and is red as at baseline. The D2 tests' own-check warning text and all prompts are unread by a person.
- The gate did not reach its desktop step (pytest is red, at baseline too; desktop/node_modules is absent, tests/js has no .mjs files).

## Proposed commits (none made)
1. D470: a check's target (T1 to T3) and its tests
2. D470: a stage is left out in one place, and by the Requester's words (T4, T5)
3. D470: the planner, not word patterns, lists a send (T6)
4. D470: the latest real-run receipt decides; a finished workflow's coverage never stops a real run (T7, T8)
5. D470: a real run's open finding becomes its item (T10)
6. D470: decision, patch row, VENDORED.md, goldens (T9, T11)
7. docs/ai/run-blockers and analysis.md

Each is the user's own identity, no trailers. `scripts/vendor_j2.py`, `sutra_app/engine/j2.py` and `VENDORED.md` change in 1 to 5, so splitting needs `git add -p`; one commit is the simpler choice. `.enforcement/rtk-gate.jsonl` stays untracked.

## Final results
| what | result |
|---|---|
| `tests/engine/test_run_blockers.py` | 187 passed. On 0c4b9dfc: 138 fail, 49 pass (the guards) |
| `scripts/gate.sh`, whole, the clean run of the same code (before Fix-up 1) | **30 failed, 14215 passed, 389 skipped, 0 errors**: the same 30 names as 0c4b9dfc (`gate_new.names` and `base_13files.names` are identical). This is the valid result; the next row is an earlier run in which the Mac slept |
| `scripts/gate.sh`, the earlier run, no shell background | 36 failed, 14196 passed, 389 skipped, 13 errors. Baseline: 30 failed, 14027 passed, 389 skipped. All 30 baseline failures are there again; none was cured |
| new in that run | `test_engine_fn_golden::test_the_prompts_equal_the_recorded_golden`: a real effect, re-recorded, passes now. The other 5 failures and the 13 errors (`tests/ops/test_exporter.py`, `test_api_ask`, `test_live_chat_real_router`, `test_scripted_conversation`, `test_startup`, `test_fake_backend::test_topics_filter_...`) came while the Mac slept in the middle of the gate. Run again: the first five files' tests all pass (141 passed). The topics test failed once more in a rerun beside two other test runs, then passed 4 of 4 alone and 2 of 2 with its whole file; on the old code it passed 5 of 5. It reads no engine code |
| after the golden fix, before the clean gate run | `test_engine_fn_golden.py`: 2 failed, 27 passed, the two baseline failures |
| `SUTRA_SLOW=1 test_engine_legacy.py` | 2 failed, 33 passed, 2 skipped, the same two on 0c4b9dfc (`test_the_content_door_and_reuse_scripts_pass`, `test_flow_script_fast_passes`) |
| DERIVE | j2.py hunks as baseline (203 lines), j2_realization.py and j2_send.py equal, 25 `--check` problems |
| `git diff --check` | clean |

Baseline failures (30, all still red): contracts/test_contract_route_table (1), engine/test_engine_fn_golden (2: events, recorder), test_engine_legacy (1: content door), test_engine_project (3), test_engine_prompts (3), test_engine_vendor (3), test_engine_workspace (1), library/test_lib_records (5), test_lib_reuse_runs (4), test_lib_wire (4), release/test_workflows_yaml (1), ui/test_fake_backend (1: pages), ui/test_shared_css (1). Each was run at 0c4b9dfc in a scratch clone; the first 6 of the spec are the prompts and vendor rows.

Diff: 16 tracked files, +1035 -197 (including docs/ai/analysis.md, changed before this stage), plus `test_run_blockers.py` (1236 lines) and docs/ai/run-blockers/. Nothing was committed or staged by that stage.

## Fix-up 1 (review round 1)

### origin/main (fetched, not merged)
Three new commits: 32ee28b6 (D469: the install step starts pip in the environment's own folder), its merge a3b91a6e, and the merge of PR #240 (39db531e). They change `engine/runenv.py`, `DECISIONS.md`, `decisions.json` and `test_engine_patches.py`; no vendored engine file, no function this branch touches. Highest there: D469, E35, P51. D470/P54 and D471/P55 are free on main and on every ref here but this branch (D468/P52 are on fix/sut-21-loops). `git merge-tree HEAD origin/main`: conflicts in `DECISIONS.md` and `decisions.json` only (both sides add at the end).

### Findings
| ID | done | change | failing first |
|---|---|---|---|
| R1-1 | fixed, commit bdc108ae (D471, P55) | `_next_stage` adds `_real_run_open()` to the archived stage's `blocked` lines; `_chain_blocked` names a line once; the net for every "Done:" in `_run` reads `_stage_blocked()` too | 8 of the 18 p55 tests fail on 48e36779 ("Done: the site is workable ..."); the passing-real-run cases and the named-once guard pass on both |
| R1-2 | fixed | `_next_stage` stores the stage's workflow ids in `stage-<stage>.json` (`workflows`); `rehydrate._chain` puts an earlier stage's aside by them | whole mock chain PRD, app, website, then a follow-up by a message. With the `_chain` line off: W-12's failed row blocks the website's item 3 and the follow-up pauses; W-12's passing row passes an item whose own workflow failed (`[True, True, True]`) |
| R1-2, found by its test | fixed (product bug, not new, also on main) | `rehydrate` put every line of receipts.jsonl into `run.receipts`, where J2 keeps only checks' rows; a `real_run`, `env_install` or send row has no `atom`/`check`, so a follow-up of any run with one stopped at its first build ("Crashed: KeyError: 'atom'"). Now only rows with both are taken; the file is still copied whole | the follow-up of both chains crashed; now it ends |
| R1-3 | test | `..._a_passing_receipt_never_changes_a_row_whose_own_check_failed` | mutant killed |
| R1-4 | test | `..._audits_own_turn_keeps_a_failing_own_check_in_the_workable_decision` (through `_turn_audit`) | mutant killed |
| R1-5 | test | `..._a_replacement_on_an_own_check_item_starts_by_itself` | mutant killed |
| R1-6 | tests | `..._only_the_latest_audits_findings_count`, `..._the_requester_dropped_is_not_added_back` | all three mutants killed |
| R1-7 | tests | `..._a_pending_real_run_does_not_hide_a_blocked_own_check_item`; the failing heading first and in the middle in `test_p54_check_gate_headings`; the running stage nothing needs in `test_p54_stage_only_later_ones` | all three mutants killed. No product bug: the code stops at the first heading that fails |
| R1-8 | left, as told | | |
| R1-9 | fixed | `_reask(clear=True)` from `_stage_decision`: "None of that can be left out, for the reason above.", not marked unclear, no event | the old code sets `unclear` |
| R1-10 | fixed | `_receipt_decides` removed. The test of the switch is now a test of Q-4's behaviour (row, outcome line, next gate) | three mutants (row, line, gate) killed |
| R1-11 | fixed | analysis.md: names, no line numbers; the planner lists sends; P1..P55. The gate's numbers above | |
| R1-12 | fixed | the three spaces, with Edit | |

### Mutants
In a scratch copy, one at a time, all of `test_run_blockers.py` (R1-1's: `-k p55` and p46 tests): R1-1 five (archive, saved file, named once, net, net's own line), R1-2 three, R1-3, R1-4, R1-5, R1-6 three, R1-7 three, R1-9 two, Q-4 three. All 22 killed; no mutant: nothing fails.

### What ties R1-1 to D470
The code does not: `_real_run_open`, `_next_stage`, `_chain_blocked` and the net exist on main and the j2.py change applies there without a conflict. Text does. `git cherry-pick bdc108ae` in a scratch clone of 39db531e: j2.py, decisions.json and test_engine_patches.py merge by themselves; conflicts in `DECISIONS.md` (D470 stands before it), `vendor_j2.py` (the PATCH_NOTES row stands after P54's; the Edits merge), `VENDORED.md` (derived) and `test_engine_vendor.py` (patch table, name, marks). The first two were resolved by keeping only D471/P55, VENDORED.md by a derivation (hunks equal to the base's 203 lines), and `test_engine_vendor.py` was not resolved or run. Then all of `test_engine_patches.py` and `test_diagram_decisions.py` passed, and with main's own j2.py the same 8 p55 tests failed. On main the table's excluded numbers are P52 to P54.

### Results
| command (under `caffeinate -i`) | result |
|---|---|
| `test_run_blockers.py` | 197 passed |
| `test_engine_patches.py` | 423 passed (18 of them p55) |
| `test_engine_rehydrate_chain.py` | 25 passed |
| `test_engine_vendor.py` | 49: 3 failed, 1 skipped (baseline's 3) |
| `test_engine_fn_golden.py`, `test_engine_prompts.py`, `test_ownership.py`, `test_diagram_decisions.py` | 65: 5 failed, 3 skipped (baseline's 2 fn_golden and 3 prompts). No golden changed |
| also: `test_engine_rehydrate.py`, `test_run_budget.py`, `test_engine_host.py`, `test_rehydrate_any_output.py`, both `test_no_type_names`, `test_agent_docs.py`, `e2e/test_scenario_followup.py` | pass; `test_lib_records.py` and `test_lib_wire.py`: their 5 and 4 baseline failures |
| derivation | j2.py's hunks the baseline's 203 lines, j2_realization.py and j2_send.py equal; VENDORED.md copied |
| `git diff --check` | clean |

### Deviations
| what | why |
|---|---|
| P55 changes one line inside P30's text and one inside P46's | no edit may split an earlier one |
| the receipts fix in `rehydrate.py` | a follow-up of any run with a real run crashed without it; no whole test of R1-2 is possible |
| the ids key is P54's, not P55's | it is R1-2, and R1-1 must stand alone |
| the app stage's workflow in the whole-chain tests is made by the test (registered and run by the engine's own code); PRD, website and follow-up are whole mock runs | the mock Adaptation makes no folder workflow that registers |

### Known gaps and follow-ups
- Runs archived before this change have no `workflows` key: in a follow-up an earlier app's workflows are still taken as current, as before (A-9, new runs only). Removing them without the archived `blocked` lines would hide the app's failure.
- The outcome's opening for an earlier stage's real run is D433's "not every done-when item is built."; the chat line "is workable: every check passes" is still posted at the end of a stage whose real run failed. Both are older; not changed here.
- Not verified: the full gate, FAST and legacy scripts, desktop and browser tests, any model run.

### Commits
bdc108ae is D471 alone. Everything else is uncommitted and unstaged.
Diff: bdc108ae 7 files, +162 -27. Uncommitted: 8 tracked files, +67 -51, and the untracked `test_run_blockers.py` (1397 lines, 1236 before this round).

## Fix-up 2 (review round 2)
On cc8c4228, uncommitted (the orchestrator commits). R2-2 was done before this round; R2-5 has its own ticket note and is not touched.

| ID | done | change | failing first (HEAD's j2.py) |
|---|---|---|---|
| R2-1 | fixed (P55) | `_goal_done` reads `_real_run_open()` before the line: "is workable: every check passes." only when it is empty, else "The <output> has open items: <its lines>." | 10 of 12 cases fail (exit 1, did not start, not judged after an error, Audit says no, sent back; each before a website and as the last stage); the passing run's 2 pass on both |
| R2-3 | test | a failed real run and a blocked item of one earlier stage are both named, once each, at six endings | no product bug: passes on HEAD; the reviewer's mutant is killed |
| R2-4 | fixed (P46's text) | the net drops a line's own final "." before it adds one | 2 of 2 fail |
| R2-6 | fixed | one clause in D470's known limits; D471's decided and known limits follow R2-1. `decisions.json` holds labels only: unchanged | |

Also in D471: what stays. Other places that say "workable" were read: the "Done:" texts go through `_chain_done`, `_goal_done`, `_ship_outcome` or the net, which all read the open real runs; "Workable (code)", the tag and `snapshot` come from `workable(audit)`, whose row the real run has written; "The site is workable. What is still open is what the Requester accepted as it is" needs the failed item to be accepted (by reading, not run).

Mutants (scratch copy, `-k p55`): line always workable, never workable, its full stop doubled, blocked lines dropped, real run dropped when there are blocked lines, net without `rstrip`, net without its stop: 7 of 7 killed; no mutant: nothing fails.

Results: the eight files named for this round: only the 8 baseline failures (3 vendor, 3 prompts, 2 fn_golden). Derivation: j2.py's hunks the baseline's 203 lines, j2_realization.py and j2_send.py equal, VENDORED.md copied from scratch. No golden changed. Test edits with the Edit tool only.

Known gaps:
- The stage line names open real runs, not the stage's blocked items: with only a blocked item left it still says "every check passes" (older, not asked for).
- "Your script is ready." (a type's own words) is still said at the last stage or single output before the outcome.
- `_goal_done`'s own outcome (`"; ".join(open_rr) + "."`) still doubles the stop when an open real run's reason ends in "."; seen by reading, outside R2-4's net.
- No gate, FAST, legacy, desktop, browser or model run.

## Merge with b255deb1
`git merge --no-commit --no-ff origin/main` on 971ebd7e (merge base 0c4b9dfc). Not committed. Main brings D468/P52 (SUT-21) and D469.

### Conflicts
| file | resolution |
|---|---|
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | both sides, in the order D467 to D471; every section of both sides is there unchanged |
| `scripts/vendor_j2.py` (5) | P52's Edits and note before P54's; P31's and P46's texts hold both sides' lines; the comment says "P55" |
| `sutra_app/engine/j2.py` (3) | the same three places: the net in `_run`, `_real_run_items`, the intake format |
| `sutra_app/engine/VENDORED.md` | copied from a scratch derivation. Rows P51, P52, P54, P55 |
| `tests/engine/test_engine_vendor.py` (3) | Edit tool. The table is P1 to P55 without P53 (reserved for another fix, absent from main's script); marks of P52, P54 and P55 |

`test_engine_patches.py`, `test_lib_records.py`, `test_lib_wire.py`, `runenv.py`, `records.py`, `wire.py` and `realization.v1.json` merged by themselves.

### Functions both sides changed
| function | main wants | this branch wants | merged |
|---|---|---|---|
| `_real_run_items` | a parked real run's items are not waited for | pending is read from the rows, `own` splits off items with a check of their own | both, and a parked workflow's run is never to come (see 1) |
| `_run`, the net | adds `_parked_lines()` | reads `_stage_blocked()` too, one full stop | this branch's net, then main's |
| `_goal_done` | no goal email while a part is parked, the closing words and `opened` name it | "is workable" only when no required real run is open (R2-1) | both, in different lines |
| `_register` | `_parked_by`, folder fields in the key, `_denied`, `wf_sig`, `refused_sig` | a done workflow's coverage is no conflict; a finding becomes its item last | both; main's new refusals all come before the item is added |
| `_cover_conflict`, `cover_now` | unchanged | done is no conflict | this branch's |
| `_repeat_stop`, `_supersede`, rejection keys, `hold_bounces` | D468 | unchanged | main's |
| `_identity_intake`, `_identity_hears_requester`, `_identity_limit` | `about` only while Decide for me is on; `_reopen`; "(recommended)" | `drop_stages`, target rules, `THEN_ON`, the question asked again | both texts (see 3 for the mark) |
| `_stages_finished`, `_blocked_items`, `_open_items`, `_ship_outcome`, `_plan_stages` | parked work | through the calls above | both |

### Where the two met, and the choice
| # | what | choice |
|---|---|---|
| 1 | Only D470 lets a done workflow cover an own-check item of a real run. When that real run is parked, `_parked_items` does not hold the item (the done workflow covers it), so it stayed "pending", which main forbids: the blocked-items ending would not be taken | `to_come` leaves a parked workflow out. `_real_run_open` and the parked line still name it, so the run ends "Done with open items"; an older receipt decides again |
| 2 (changed, see Merge follow-ups) | P52 does not resubmit refused work "in the same state". D470's finding rule makes the validator read the latest audit, which the state did not hold: work a new audit makes right went to Identity's edit, or was parked, instead of registering | `_work_state` counts the audits |
| 3 | `_stage_opts` cuts an option at `THEN_ON`, and with it P52's "(recommended)" at its end | the mark stays. When the recommended option is the removed "stop", none is marked |
| 4 | a conflict with a running workflow, refused until parked: when that workflow is done, D470 would let the same work register, D468 keeps it until the Requester speaks | D468's, unchanged |

No contradiction without a safe answer. A real run whose item a done workflow covers registers, twice in a row too, with no rejection and no Identity call. Refusals that remain (a running cover, two findings) go through P52's edit at the second time, and an edited `fixes` adds the item.

Known, not changed: the stage line still says "is workable: every check passes" when only a part that is not a real run is parked; a parked real run can be named twice (as a real run and as a part); a P52 settle question does not hear "leave out the website" (D470's two replies only); rows of the audit that a receipt passes leave `all_pass` false, which strict mode refuses in `audits.json` (main's code).

### Results (under `caffeinate -i`; `j2.__file__` printed for both trees)
| what | merged | b255deb1 (scratch clone) |
|---|---|---|
| the twelve files named for this merge (`test_run_blockers.py` is not on main) | 17 failed, 1276 passed, the same 17 names | 17 failed, 1040 passed |
| red | fn_golden 2, prompts 3, vendor 3, lib_records 5, lib_wire 4 | the same |
| goldens | none differs beyond main's red ones, none re-recorded | |
| derivation from `ee659fb5` | 203 residual lines, line for line main's own; j2_realization.py and j2_send.py equal; 25 `--check` problems | 203 |
| test functions | none of either side lost (`test_p22_a_done_workflow_...` was split by D470; the vendor table test has one new name) | |

Ten scratch tests of the meeting points above pass, with strict mode on D2's goal and workflows, receipts, the stage file's `workflows`, and `deliverables.json` with `sends`. Mutants of choices 1, 2 and 3 are each killed by one. They are not in the repository (test files stay as merged), so no committed test holds choices 1 to 3. Main's own line `not in left` is killed by no p52 or p54 test in the merged code, because choice 1 overlaps it; it stays.

Not verified: the full gate, FAST, legacy, desktop and browser tests, any model run or beta.

## Merge follow-ups
### 1. The state key (changes choice 2)
`_work_state` is main's again: decisions and statuses, no audits. The finding rule keeps its own mark: `refused_sig` holds whether the finding was there at the refusal (`_sig_finding`, only for the rule `real_run_checks`); `_drop_identical` sends the same work on when it was not and now is. The audit count is gone: the strict split holds D2, so the capped form was not needed.

| reader | key |
|---|---|
| `_register` stores, `_drop_identical` compares `refused_sig` (the loop check) | main's state, plus `finding` |
| `hold_bounces`, `_settle_holds` | none of the two |
| `_is_parked`, `_parked_items`, `_parked_by`, `_park_row` | none: status, failure and row line |
| `_fix_rejected`, `_repeat_stop`, `_was_asked` | D431's key and the line of work, never a state |

Failing first: `test_p52_a_new_audit_alone_never_resubmits_refused_work`, eight audits, one or two lines of work. b255deb1: each line reaches the validator once (passes). 5076c9fc: all eight do (fails). `test_p54_item_a_new_audit_that_changes_nothing_...` fails there too (a D470 rule, not on main). `test_p54_item_work_a_new_audit_makes_right_registers` is D2's positive.

### 2. The merge decisions are pinned
The ten scratch tests are in `test_run_blockers.py` (names `p54_run`, `p54_item`, `p54_stage`). None changed what it asserts; D2's (choice 2) also runs the case already asked about, and checks that Identity is not called again. The records test says in code what its helper did (the made-up charter's other fields are refused, ours are not).

| mutant of the merged code | killed by |
|---|---|
| choice 1: `to_come` counts a parked workflow | `..._a_parked_run_over_an_own_check_item_is_not_waited_for_but_named` |
| choice 2: main's state, no finding mark | `..._work_a_new_audit_makes_right_registers` |
| choice 2: the audit count in `_work_state` | `test_p52_a_new_audit_alone_...` (2), `..._changes_nothing_for_it_...` (2) |
| choice 2: no memory of the finding; any rule; no finding asked for | `..._a_finding_that_was_there_already_is_no_change`; `..._changes_nothing_for_it_...`; both that and the positive |
| choice 3: `_stage_opts` cuts the mark | `..._keeps_the_recommended_mark` |
| main's `not in left` removed | none, as before (choice 1 overlaps it) |

### 3. all_pass follows the receipt (real; on main too)
Through `_turn_audit` and `_real_run_once`, on b255deb1 and on this branch: an item that failed at the audit and passed on its receipt left `all_pass` false (strict mode accepts it: D430's exception, `after_real_run` is there), and a row that passed at the audit (an item with its own check, or a charter without `item_checks`) and failed on its receipt left `all_pass` true. The second is refused in strict mode ("all_pass is true, but these rows do not pass"). The merge report's refusal came from its fixture. Not new here; D470's own-check items make the second likelier. Now `_real_run_once` sets `all_pass` from the rows, rubric and conditions as the audit and a settled dispute do.

| who reads `all_pass` | effect |
|---|---|
| done and outcome (`workable`, `_real_run_open`, `_goal_done`) | none: they read the rows |
| `j2_artifact_lib.stage_audit` | said "pass" for a stage whose receipt failed; now "fail" |
| page and wire (audits tab, artifact cards), the report's counts (`_metrics`) | said all pass; now as the rows |
| `state()`, every agent's STATE | the value after a receipt is now true; no golden has a real run |
| `library/evaluation.py` (strict) | accepts both |

Test: `test_p54_run_all_pass_follows_the_rows_a_receipt_decides` (eight cases; four fail before). Mutants: no recompute, conditions ignored, withdrawn ignored, rubric left out: each killed.

Found there, changed in 4: the row verdict "FAIL".

### Results of the follow-ups
The eleven files named for them, under `caffeinate -i`: 17 failed, 1184 passed, 4 skipped; the 17 are main's (fn_golden 2, prompts 3, vendor 3, lib_records 5, lib_wire 4), the goldens' failures line for line those of 5076c9fc. No golden changed. Derivation: the same 203 residual lines as main's, j2_realization.py and j2_send.py equal, 25 `--check` problems. Not run: the full gate, FAST, legacy, desktop and browser tests, any model run or beta.

### 4. A failed receipt's row says NEEDS_REVISION (was "FAIL", on main too)
`_real_run_once` writes the word the library knows, as an expect mismatch's row always had. `pass` stays false and the note names the receipt. Readers of a row's verdict:

| reader | change |
|---|---|
| `workable`, `_findings`, `_gaps`, Adaptation's `fails`, STATE, a fix workflow's `findings_to_fix`, Audit's `say` and tally | the word only (choice of rework reads `pass`) |
| `failure_signature` (same failure twice in a row) | a failed receipt, then an audit in which Audit itself files NEEDS_REVISION on that item with no new real run to come and nothing else failing, is now the same failure: one question to the Requester instead of one more rework. It was so already when Audit had judged the run. A replacement's run that is to come is left out, as before |
| `TO_BE_CONFIRMED`, `UNPAID`, `WITHDRAWN`, PASS tests (`_tbc_blocked`, `_learn`, `_metrics`, studio, template library); D2's open finding (`extra_issues` only); `refused_sig`, holds, P28's build failure; `_real_run_receipt` (reads the receipt) | none |
| page (agent cards `VERDICT`, audits table), artifact and agent views, wire (`Id`), `stopwords._plain_item`, `fnodes/output` (an agent's reply, not the stored row) | a card says "needs revision", not "failed"; the red mark and the note stay; stored FAIL rows still read |

Test `test_p54_run_a_failed_receipts_audit_is_a_valid_record_and_never_passes` (exit 1 and did not start fail on 4142f206, four cases; unjudged, two, writes no row and is a guard). The mutant "FAIL" back dies. Two tests pinned the literal and now say the word and `pass` false: `test_p46_a_failed_real_run_never_runs_again`, `test_p33_no_judge_call_when_the_run_did_not_pass`. Five archived runs' `audits.json` (checked on copies) are refused in strict mode for their FAIL row only; files already written stay refused.

Found, not changed (main too): a charter condition's `from_charter` is not in the library's `ConditionResult`, so an audit with one is refused in strict mode.
