# Plan: run blockers
Branch: fix/run-blockers (worktree; stay in it)

Read first: architecture.md. Provisional ids P54 and D470 in code, comments and test names.

Owner, 2026-11-30: Q-3 yes (T10 is built), Q-4 yes. Cuts accepted: FR-6 (T2 stores nothing), FR-32's rebuild (T5 asks again with the shorter option list), FR-86 merged into FR-80; FR-26, 34, 54 to 57, 62, 72 are acceptance criteria only. The owner's rule on commits: none at all.

## Rules for every step
| rule | how |
|---|---|
| commits | none until the owner says so. Every step ends with "commit point"; leave the work uncommitted. When allowed: the user's own git identity, no Co-Authored-By line, no PR footer, paths named one by one (never `git add -A`); `.enforcement/rtk-gate.jsonl` stays untracked. No push |
| tests | written before the code, with the Edit tool only (no sed, no script). Run them on the old code and keep the output: the ones named "fails" must fail for the reason given, the guards must pass |
| where code goes | `scripts/vendor_j2.py` first, then the same text by hand in the vendored file. Inside an earlier patch's new text: amend that Edit (A-4). Anchors are text of the derivation, not of the tree. Never run `vendor_j2.py` with the checkout as `--dest` (A-5) |
| never | prototypes/j2, ~/.sutra-pro, ~/.sutra-pro-beta, live_smoke.py, a model run, install_app.py unless asked |
| plain git blocked | `rtk git ...` or prefix `RTK_SKIP=1` |
| names | no owner name, no home path in any file under sutra-pro/ |

Commands (from `sutra-pro/`; `$S` is an empty scratch folder outside the checkout):
- **DERIVE**: `rm -rf "$S/d" && scripts/py scripts/vendor_j2.py --source "$S/j2" --commit ee659fb54aec75bf7f5139516791aee20a0474fa --dest "$S/d"` then `diff "$S/d/sutra_app/engine/j2.py" sutra_app/engine/j2.py > "$S/now.diff"`; `grep -c '^[<>]' "$S/now.diff"` equals the baseline's count, and `diff <(grep '^[<>]' "$S/base.diff") <(grep '^[<>]' "$S/now.diff")` is empty; `j2_realization.py` and `j2_send.py` are equal to the derivation. Then `cp "$S/d/sutra_app/engine/VENDORED.md" sutra_app/engine/VENDORED.md` (every step, so the patch-table test reads the truth).
- **PATCH**: `scripts/py -m pytest tests/engine/test_engine_patches.py tests/engine/test_engine_host.py tests/engine/test_run_budget.py tests/engine/test_engine_rehydrate_chain.py -q`
- **FAST**: `scripts/engine_gate.sh` (the three legacy scripts, flow with `--fast`)

## Steps
- [ ] T0: baseline
  - Files: none
  - Change: `(cd .. && git archive ee659fb54aec75bf7f5139516791aee20a0474fa prototypes/j2 | tar -x --strip-components=2 -C "$S/j2")`; derive once and keep `$S/base.diff` (243 output lines for j2.py on 0c4b9dfc, 25 `--check` problems).
  - Tests: PATCH, FAST, `scripts/py -m pytest tests/engine/test_engine_vendor.py tests/engine/test_engine_prompts.py tests/library/test_lib_goal.py tests/test_diagram_decisions.py tests/test_ownership.py -q`; list every failure. Expected: 3 vendor, 3 prompts (spec, "Baseline").
  - Done when: the list is written in the handback. No later step may add to it.
  - Covers: AC-50

- [ ] T1: patch row and table (scaffold) and the target rules, pure functions
  - Files: scripts/vendor_j2.py, sutra_app/engine/j2.py, tests/engine/test_engine_patches.py, tests/engine/test_engine_vendor.py
  - Change: `TARGET_NEEDS`, `target_ok`, `loose_heading` (used by `corrected_check`), `repaired_checks` beside `check_problems`. PATCH_NOTES `"P54"` (D470, prompt-changing per D249). Vendor test: name, docstring, `range(1, 55)` with 52 and 53 excluded on this base, one mark `("j2.py", "def target_ok")`. Update the Edit comment at vendor_j2.py:74.
  - Tests first: `test_p54_check_shapes` (every row of FR-1, malformed and valid; `expect` null, "5", "five", -1, infinity); `test_p54_check_repairs` (Requirements, "Requirements section", ["Requirements"] -> R on agent_prd; "All numbers", "Cross section", facts -> no repair; list of headings -> two). Fail on old code: no such functions. `-k p54_check`
  - Done when: those pass, the existing `corrected_check`/`check_problems` tests pass unchanged, vendor test for the table passes, DERIVE.
  - Covers: FR-1, 4, 10, 11, 16
  - Commit point: "D470: what a check's target must be, and its repair from declared data (P54)"

- [ ] T2: the gate
  - Files: scripts/vendor_j2.py (amend P30's Edit at :2193), j2.py, tests/engine/test_engine_patches.py
  - Change: `_run_item_check` `except Exception`; `_item_check_gate` by the order in architecture.md (no receipt rule yet).
  - Tests first: `test_p54_check_gate_repairs_and_stores` (T1: PASS, nothing written back; old: blocked), `..._repaired_failure_blocks` (T2: duplicate R2, no ids; old: evidence says "Requirements1"), `..._malformed_passes_with_warning_once` (T3: verdict, note, one chat warning over two audits, event; old: blocked), `..._table` (T4; old: malformed rows block), `..._valid_but_wrong_blocks` (T5, guard, includes menu.html and "₹500"), `..._headings` (T6; old: blocked), `..._raising_check_never_ends_the_run` (`test-passed` with []; old: IndexError). `-k p54_check`
  - Done when: PATCH, FAST equal to baseline, DERIVE.
  - Covers: FR-2, 3, 5, 6, 7, 8, 9, 15, NFR-5
  - Commit point: "D470: an unreadable check target never blocks text that passes (P54)"

- [ ] T3: the charter's check targets (prompt and stamp)
  - Files: scripts/vendor_j2.py, j2.py, tests
  - Change: intake format, `_item_checks_from` repair, `_stamp_check` reason.
  - Tests first: `test_p54_check_intake_prompt_says_the_targets` (AC-7; old: text absent), `..._charter_refused_once_then_work_starts` ("All numbers"; old: accepted at once), `..._charter_repaired_at_the_stamp` ("Requirements" -> R; old: stored as sent), `..._missing_check_still_asks` (guard, with host test :456), `..._chain_has_no_limit_pause` (T8 with the T1 charter; old: `limit`).
  - Done when: PATCH, FAST, DERIVE.
  - Covers: FR-12, 13, 14, NFR-1
  - Commit point: "D470: Identity is told what a check's target means, and a wrong one is refused (P54)"

- [ ] T4: `_drop_stages` and its needs; the funding question uses it; file prefix
  - Files: scripts/vendor_j2.py, j2.py, sutra_app/engine/rehydrate.py, tests/engine/test_engine_patches.py, test_engine_rehydrate_chain.py
  - Change: `_stage_needs`, `_drop_stages`, `_stage_decision`, `_write_doc`, rehydrate.py:290, `_auto_reuse_pick`.
  - Tests first: `test_p54_stage_needs` (T12: LLD; LLD and app; HLD and LLD; LLD and send; no plan; unreadable plan; old: no such method, and `_stage_decision` drops the LLD without a reason), `..._prefix_stays` (T17, through `_stage_decision`; old: wrong name; and the follow-up in the rehydrate file; old: versions not found), `..._auto_reuse_keeps_it_out` (T16; old: back in), `..._refused_in_full_asks_again` (FR-39; old: dropped).
  - Done when: PATCH (existing `_stage_decision` tests unchanged), FAST, DERIVE.
  - Covers: FR-22, 23, 24, 25, 33, 35, 36, 39, NFR-5
  - Commit point: "D470: a stage is left out in one place, and never one a later stage needs (P54)"

- [ ] T5: the two Identity replies
  - Files: scripts/vendor_j2.py (amend P51's Edit at :3595 and its neighbour), j2.py, tests
  - Change: `_removable`, `_stage_fmt`, `_hear_stages`, `_stage_opts`, `then_on`; calls in `_identity_intake`, `_identity_hears_requester`, `_identity_limit`.
  - Tests first: `test_p54_stage_removed_at_charter_drop` (T9: every place of FR-31, no deed receipt; old: still listed), `..._removed_at_limit_then_option_2` (T10; old: options list it), `..._bad_keys` (T11, guard), `..._all_later_removed_ends` (T13; old: goes on), `..._picks_auto_and_dollars_remove_nothing` (T14, guard; call count for the dollar answer is 0; the prompts of a pick are byte-identical), `..._drop_with_only_a_stage_keeps_items` (T15; old: items dropped), `..._identitys_claim_never_stands_alone` (T18; old: claim alone), `..._prompt_without_later_stages_is_unchanged` (guard).
  - Done when: PATCH, FAST, DERIVE.
  - Covers: FR-20, 21, 26 to 32, 34, 37, 38, NFR-1, NFR-3
  - Commit point: "D470: the Requester's words remove a later stage (P54)"

- [ ] T6: sends from the planner
  - Files: scripts/vendor_j2.py, j2.py, j2_realization.py, tests
  - Change: as architecture.md, bug 3 (P46's Edit at :3512 holds the `deliverable_mocks` call: amend it).
  - Tests first, with a stated planner reply and `detect_deeds` made to raise where the test is not the mock's: `test_p54_send_not_from_words` (T19; old: stage added), `..._explicit_sends` (T20; old: ignored), `..._last_plan_counts` (T21; old: ignored), `..._four_template_paths` (T22; old: words decide), `..._prompt_rule_and_plain_fmt` (AC-44; old: rule absent).
  - Done when: PATCH, FAST (the legacy send block uses the offline mock and needs `SUTRA_SLOW=1 scripts/py -m pytest tests/engine/test_engine_legacy.py -q` once), DERIVE. Legacy edits only where a test reaches a send other than through the offline mock; name each.
  - Covers: FR-50 to 57, NFR-1, NFR-2
  - Commit point: "D470: the planner, not word patterns, lists a send (P54)"

- [ ] T7: the latest receipt decides (no registration change yet)
  - Files: scripts/vendor_j2.py (amend P30, P31, P33, P46 Edits), j2.py, tests
  - Change: `_real_rows`, `_receipt`; `_real_run_items` pending rule; `_real_run_open`; `_real_run_once` rows; `_run_item_check`; `real_run_item_ok` removed.
  - Pinned tests changed on purpose: the `real_run_item_ok` halves of :3097, :3124, :3737 (asserted from the receipts instead).
  - Tests first: `test_p54_run_a_later_failure_is_not_hidden` (T28: exit 1 and not judged in one process, plus mismatch in copied rows; old: passes), `..._later_pass_wins_and_starts_by_itself` (T29; old: W-2 not started), `..._writes_only_its_own_rows` (T30, both ways; old: overwritten).
  - Done when: PATCH, FAST, DERIVE.
  - Covers: FR-63, 68, 69, 70
  - Commit point: "D470: the latest real-run receipt decides its items, and only its items (P54)"

- [ ] T8: D1, a done workflow's coverage and an item with its own check
  - Files: scripts/vendor_j2.py (amend P22 :718, :756, P30, P33, P46), j2.py, tests
  - Change: two status tuples; `_own_check`, `_receipt_decides` (the Q-4 switch, one line), `own=`, the receipt rule at the gate and in `_real_run_once`, the two prompt sentences.
  - Pinned test changed on purpose: :1394 (done): split; the refusal half now registers, the repeat-stop half uses a running workflow.
  - Tests first: `test_p54_run_registers_over_a_done_workflow` (T23, messages 223 to 244 replayed through `_register`, `_identity_audit`, receipt, verdict; old: refused), `..._own_check_failing` (T24), `..._receipt_not_passing` (T25, six cases, and the next audit), `..._two_done_workflows` (T27; old: refused), `..._running_held_own_covers` (T26, guard), `..._once_and_no_answer` (T31, guard), `..._prompts` (T32; old: no sentence), `..._never_a_warning_pass` (T33, guard), `..._q4_switch` (with `_receipt_decides` replaced, the own-check item keeps its row).
  - Done when: PATCH (:1357 to :1384, :1410, :1418, :2398, :2996 unchanged), FAST, DERIVE.
  - Covers: FR-60, 61, 62, 64 to 67, 71, 72
  - Commit point: "D470: a finished workflow's coverage never stops a real run (P54; amends D246, D436, D452)"

- [ ] T9: records, VENDORED.md
  - Files: scripts/vendor_j2.py (PATCH_NOTES row, header text), sutra_app/engine/VENDORED.md, docs/DECISIONS.md, docs/diagram/decisions.json
  - Change: VENDORED.md is copied from `$S/d` (as on 0c4b9dfc, where the two are equal). `## D470 — ...` with sources, decided, why, rejected, known limits, diagram label; amends D433, D246, D436, D452; D467 unchanged; D249 applies; `{"id": "D470", "label": "run blockers (P54)", "anchor": "band:DEPARTMENT RUNTIME"}`. RELEASES.md: not touched (spec).
  - Tests: `scripts/py -m pytest tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py -q`; `--check` still 25 problems.
  - Done when: only the T0 failures remain.
  - Covers: NFR-6, AC-50
  - Commit point: "D470: decision, patch row and VENDORED.md (P54)"

- [ ] T10: D2 (the owner said yes, Q-3): the open finding becomes the item
  - Files: scripts/vendor_j2.py, j2.py, tests
  - Change: `_real_run_finding`, the `_register` branch, `_owned_items`, `_flag_unpaid`; one line in D470 and the PATCH_NOTES row; VENDORED.md copied again.
  - Tests first: `test_p54_item_message_229` (T34; old: refused), `..._message_242` (T35, pass and fail by receipt; old: "checks is empty"), `..._nothing_qualifies_or_two` (T36, guard for the first), `..._bad_folder_expect_secret_host` (T37, guard), `..._same_number_as_the_finding` (T38; old: no item).
  - Done when: PATCH (:1418 unchanged), FAST, DERIVE.
  - Covers: FR-80 to 86
  - Strike: skip this step. Nothing in T1 to T9 or T11 names it.
  - Commit point: "D470: a real run's open finding becomes its item (P54)"

- [ ] T11: the one golden re-record (after T10 or its strike)
  - Files: tests/engine/golden/prompts_*.json of the scenarios that pass on 0c4b9dfc and now differ
  - Change: `scripts/py scripts/record_engine_golden.py --engine --check` lists them; then `--engine --out-dir tests/engine/golden --scenario <name>` for each. Not `prd`, not `design_docs` (red on the base: spec, Baseline); no hand edit.
  - Tests: before/after text of one intake and one planner call compared; only NFR-3 changes. `scripts/py -m pytest tests/engine/test_engine_prompts.py -q`: the T0 failures only.
  - Done when: the call counts, outcomes and spends of the re-recorded files are unchanged.
  - Covers: NFR-1, NFR-3
  - Commit point: "D470: prompt goldens re-recorded (D249)"

- [ ] T12: merge time, owner's word needed
  - Change: fetch `origin/main`; check the next free D and P on main (D468/P52 and D469/P53 are taken by others); renumber D470/P54 and the `test_p54_` names if needed; merge main; redo DERIVE with a new baseline of merged main; copy VENDORED.md; fix the table test's excluded numbers.
  - Done when: no conflict left, DERIVE clean.
  - Covers: AC-50

- [ ] T13: full test and lint pass, in the foreground
  - Change: none
  - Tests: `scripts/gate.sh` (about 15 minutes) when the owner clears it; `SUTRA_SLOW=1 scripts/py -m pytest tests/engine -q`; `rtk git diff --check`. There is no separate linter in the gate.
  - Done when: only the T0 failures remain, each named; say what was not verified (no model run, no beta install).
  - Covers: all
