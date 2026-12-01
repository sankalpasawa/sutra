# Architecture: run blockers

Paths are relative to `sutra-pro/`. `j2.py` means `sutra_app/engine/j2.py`. Lines are those of 0c4b9dfc. Names in `code` without a line are new. Provisional ids: D470, P54 (renumbered at merge; D468/P52 and D469/P53 are others').

## Context
Four faults, one shared root each. The fix puts one rule at that root; no model call, dependency, file format or library model is added.

| bug | root | one shared point |
|---|---|---|
| 1 check target | an item's check has no target contract and no repair | `target_ok` + `repaired_checks`, called at the stamp and at the gate |
| 2 removed stages | no reply field can change `self.stages` | `_drop_stages`, called by `_hear_stages` (both Identity replies) and `_stage_decision` |
| 3 sends | word patterns over the brief decide | `sends` in the plan, read in `_deliverables` |
| 4 real runs | a done workflow's coverage counts as ownership of the verdict; an older receipt can win | two status tuples in `_register` / `_cover_conflict`; `_receipt` (latest row) |

## Approach

### Bug 1: check targets (FR-1 to FR-16)

New module-level code beside `check_problems` (j2.py:1350):

| name | what |
|---|---|
| `TARGET_NEEDS` | dict: check type -> one plain sentence on what `target` (and `expect`) must be. Used in three places: the intake prompt (FR-12), the stamp's reason (FR-13), the gate's warning (FR-8). So the words cannot differ |
| `target_ok(c)` | False only for a malformed check (FR-1 table). Reads `type`, `target`, `expect`. `as_int(expect, -1) < 0` is the rule for the two counting types, the same reader as `run_check` (j2.py:1489). `j2_check.parse_step` / `MAX_STEPS`, `NAMED_TESTS`, `heading_target` are reused. Unknown type, `real-run`, `render-check`: True |
| `loose_heading(target)` | the one expression inside `corrected_check` (j2.py:1771), lifted out unchanged; `corrected_check` calls it. Results for atoms do not change (FR-16) |
| `repaired_checks(c, kind)` | `[]` (no repair) or the list of checks that replace `c`. (a) one-string list -> string, not for facts-present; (b) malformed ids-unique -> the prefix of the one section of `j2_types.template(kind)` whose name equals the target or its loose reading (`squash` equality) and that has exactly one `ids_sequential` prefix; (c) a heading target whose loose reading equals a declared section name; (d) a list of headings -> one check each. Steps chain: `["Requirements"]` becomes "R". Needs no document |

Changed functions:

| where | change |
|---|---|
| `_run_item_check` j2.py:11350 | `except (OSError, ValueError)` becomes `except Exception`: a malformed check that raises (`test-passed` with `[]`, `target[0]` at :11371; `OverflowError` in `as_int`) is "did not run" and never ends the run. `BudgetReached` is a BaseException and still passes through |
| `_item_check_gate` j2.py:11377 | see below |
| `_item_checks_from` j2.py:11213 | after the type filter, a repair of one check (a, b, c) replaces the row (FR-13) |
| `_stamp_check` j2.py:6841 | also lists malformed items: number, type, recorded target, `TARGET_NEEDS[type]`. Both faults go in one reason, so Identity hears both at the first refusal |
| `_identity_intake` j2.py:6648 | after `item_checks`, one line per offered type from `TARGET_NEEDS`, and `{section: prefix}` from the template when `ids-unique` is offered |

Second refusal (FR-14) needs no code: a malformed item is in `item_checks`, so `miss` (j2.py:6816) is empty and the existing "accepted after two attempts" path runs.

Gate, in order (one row at a time):
```
chk missing                      -> block, as today
res = run(chk); pass             -> receipt rule (bug 4), else keep
fix = repaired_checks(chk, self.output)      (any exception: [])
fix: run every one; all pass     -> receipt rule, keep, event (FR-6 cut: nothing written back)
     not all pass                -> block with the failing fix's evidence
not target_ok(chk)               -> PASS_WITH_WARNING, note, one chat warning per item per stage, event
else                             -> block, as today
```
`real-run` is always `target_ok`, so it can never reach the warning (FR-71). `PASS_WITH_WARNING` is already a pass (j2.py:13276), counted in the report (:13740) and in the tally (:13293). "Once per item per stage" is an in-memory set `(stage_kind, item text)`; a follow-up may post it once more.

Failure behaviour: an exception in `repaired_checks` or `target_ok` blocks (NFR-5). A repair that fails blocks with its own evidence (duplicate R2).

### Bug 2: removed stages (FR-20 to FR-39)

Five small methods beside `_stage_decision` (j2.py:5927):

| name | what |
|---|---|
| `_removable(h)` | the later stages (`self.stages[self.stage_i + 1:]`) when the Requester typed the answer or a change request, else `[]`. `[]` for: no answer; `ONLY_PICK`; text equal to an offered option of `h["asked"]`; the last user message has `auto`; `h["usd"]`. The same gate decides whether the field is in the prompt and whether it is read (FR-21, 27, 28) |
| `_stage_fmt(h)` | `("", "")` without removable stages, so prompts stay byte-identical; else the field text and the task text |
| `_stage_needs(k)` | the documents a stage needs: `depends_on` of its type plus `serves` of the workflows its own workflows list in `inputs_from`, from `deliverables.json` (`_read`). Direct links only. `set()` for a send. Any exception: every document of `self.docset` (NFR-5) |
| `_drop_stages(keys)` | takes the keys that are later stages (others: event). `while` a key to drop is needed by a later stage that stays, take it out and remember who needs it (settles FR-24). Sets `stages` and `docset`; posts "Left out on the Requester's decision: ..." and one line per refusal ("the agent LLD is not left out: the pulse app is still to be made and is written from it"). Returns the keys removed |
| `_hear_stages(r, h)` | applies `r["drop_stages"]`. Non-empty list of strings: `_drop_stages`, `decisions[-1]["left_out"]` (only when `h["answer"]`), and code's words replace `to_requester`, `say`, `to_agents` (FR-37). Empty: one system line "Still to be made: ..." (FR-38). True when the field was not empty |

Reply field (both prompts): `"drop_stages": [str] (keys of STAGES STILL TO MAKE that the Requester asked to remove from this run; [] otherwise)`.
Task text: `STAGES STILL TO MAKE (key: what it is): {json}. drop_stages lists only a stage the Requester's words ask to remove from this run. Code removes it and tells the Requester what was left out and what was not; never say yourself that a stage was removed.`

Changed functions:

| where | change |
|---|---|
| `_identity_intake` j2.py:6652-6688 | format and task get `_stage_fmt`; `_hear_stages(r, h)` right after the call, before the questions branch (:6689) and before any refusal (FR-29) |
| `_identity_hears_requester` j2.py:7081-7135 | the same; `_hear_stages` only when not `coded`. When it returned True: `q, h = self._stage_opts(q, h)`, `choices = h["choices"]`, and `decision == "drop"` with no items becomes None, so the existing `_reask` runs (FR-30) |
| `_stage_decision` j2.py:5945-5966 | `gone = self._drop_stages(named)`; nothing removed: `_reask` (FR-39); the early `left_out: named` at :5948 goes. Under the gate, `stage_i + 1` is exactly the old `i` (or `i + 1` when started: `_advance` sets `stage_i = i - 1`, j2.py:5822) |
| `_identity_limit` j2.py:7454-7464 | the ship option's stage words come from `then_on(words)`, so `_stage_opts` can cut exactly them |
| `_stage_opts(q, h)` | `_reask` repeats stored options; after a removal this leaves out "stop", cuts the stage words off the ship option, keeps `options`, `budget` and `choices` aligned, and replaces Identity's question text by "What should the team do now?" (FR-32 as cut). No model call |
| `_auto_reuse_pick` j2.py:4043, 4015 region | template stages and extras minus every key in any `decisions[*]["left_out"]` (FR-33); no new attribute |
| `_write_doc` j2.py:11870 | `tag = f"{kind}-" if self.site_tag else ""` (FR-35): `site_tag` is set once in `_plan_stages` (:5681) and is never empty after `_begin_stage` (:6001) |
| `rehydrate.py:290` (Sutra's file, hand edit) | `if len(stages) > 1 or any((src / "site").glob(f"{last}-v*.md"))` |

Needs no code: live view, snapshot, summary, report, run card, options and lines read `self.stages` (FR-31); all later removed ends through `_advance` returning False (FR-26); a removed stage cannot start because only `_advance` starts stages (FR-34).

### Bug 3: sends (FR-50 to FR-57)

| where | change |
|---|---|
| `DELIVERABLES_FMT` j2_realization.py:558 | `"sends": ["send_email"\|"send_slack_message"] ([] when none)` |
| `types_text` j2_realization.py:638 | one rule: `sends: list a send only when the Requester asks that a finished document of this run be sent to them by email or Slack. What the built product will do is not a send of this run, and a sentence that forbids sending is not one.` `plan_fmt()` without types is unchanged |
| `deliverable_mocks` j2_realization.py:1191 | new argument `sends=lambda: []`; the mock plan carries it. A callable, so `detect_deeds` runs only when the mock plan is really asked for |
| `_deliverables` j2.py:5689 | `self.plan_sends` set only after the `if not chosen` stop (:5734), from `r["plan"]["sends"]`, keys in the fixed order email, Slack; unknown entries: event. Mock: `mock_sends` when a test sets it, else `detect_deeds` |
| `_plan_stages` j2.py:5661 | `self.plan_sends = []` before planning; `deeds = self.plan_sends` after. `names_other` and the no-document line are untouched and now follow the planner (FR-55) |

FR-56 needs no code: a template used in part never calls `_deliverables`; a planner that named nothing buildable returns before `plan_sends` is set. `r["plan"]` is the last plan of `plan_goal` (j2_realization.py:884), so a revision without the field means none.

### Bug 4, D1 (FR-60 to FR-72)

Registration, two tuples:

| where | change |
|---|---|
| `_register` j2.py:9926 | `cover_now`: status `running`, not `running` or `done`. `covered` (:9911, pricing) is untouched |
| `_cover_conflict` j2.py:10158 | `done` leaves the searched statuses; docstring follows. A running, registered or held workflow keeps its text; `batch` and own-covers refusals are untouched |

Receipts. `receipts.jsonl` is the one truth; three small methods, and `real_run_item_ok` goes:

| name | what |
|---|---|
| `_real_rows()` | all `real_run` rows; replaces the two file readers in `_real_run_answer` (:6165) and `_real_run_row` (:6252) |
| `_receipt(t)` | `(row, passed)` of the latest row whose `checks` holds item t's number, or `(None, None)`. passed: `ran`, `exit == 0`, and (no `audit` key, an old row, or `audit[n].verdict == "PASS"`). Mismatch, no finding, not judged are all NEEDS_REVISION in the row already (:6333, :6341, :6454) |
| `_own_check(t)` | the recorded check's type is neither None nor `real-run` |
| `_receipt_decides(t)` | **the Q-4 switch, one line.** `return True`. If the owner answers no: `return not self._own_check(t)`. Read at the gate, in `_real_run_once` and in `_real_run_open`, nowhere else |

| where | change |
|---|---|
| `_real_run_items` j2.py:6152 | new `own=False`: items with an own check are left out (FR-65), so `after_real_run` (:13330), `_open_items`, `_blocked_items`, `_tbc_blocked` follow. `_real_run_pending` (:6177) passes `own=True`: it still holds "Done:". pending: an item stays pending while a registered, held, running or done workflow that checks it has no row, even if an older one has (today any receipt ends it, :6156) |
| `_real_run_open` j2.py:6267 | an item passes when `_receipt(t)` passed. A workflow is listed when it has no row, or when its row is the latest of a failing item. Reason: `real_run_why`, else `not_judged`, else the row's evidence. Items `_receipt_decides` says no to are not required |
| `_real_run_once` j2.py:6358-6370 | rows of `mine` only (FR-69). An own-check item: a passing receipt leaves the row as it is; a failing one fails it with the receipt note. `after_real_run` loses `mine` only |
| `_run_item_check` j2.py:11355 | real-run: `_receipt(text)` passed; evidence texts unchanged |
| `_item_check_gate` | "receipt rule": an own-check item whose check passed, with a receipt that did not pass, not pending, and `_receipt_decides`, is BLOCKED_BY_EVIDENCE "its own check passed, but the latest real run that checks it (W-n) did not pass: ..." |
| `_judge_real_run` j2.py:6424 | for own-check items only, one sentence: judge whether the output shows the run did what its `why` says; code runs the item's own check separately (FR-66) |
| `_real_run_note` j2.py:6240 | for own-check items only: both the item's check and the receipt must pass; a pending run is no failure (FR-67) |

The pending change is needed, not extra. Today a replacement's run is started only by a direct call: after W-1's receipt failed, W-2's item is unmasked, the gate blocks it, `held` (:7620) is not empty, W-2 never runs.

Other limits hold because nothing near them changes: once per id (`_ran_real_run`), P43 (`_real_run_nums` includes own-check items), D467, folder, secret, host and `expect` rules.

### Bug 4, D2 (FR-80 to FR-86; accepted, Q-3 yes; last and separate)

| where | change |
|---|---|
| `_real_run_finding(w, checks, at)` | `(finding, None)`, `(None, why)` or `(None, None)`, by FR-80 and FR-83: `self.audits[-1]["extra_issues"]`, ids in `fixes`, verdict not a pass, criterion not blank and not in `charter_items` (covers FR-86) |
| `_register` j2.py:10057-10082 | with a finding, the `bad` list is skipped; after the hosts test, the last test, the criterion joins `done_when`, `charter_items`, `item_checks` (`{"type": "real-run", "target": null}`), goal.json saved, event, chat line; `checks` becomes the new number. Two qualifying: refused. None and empty: today's text plus the way on |
| `_owned_items` j2.py:11222 | items of `fixes` with check `real-run` are skipped (FR-84: F-46 and item 46) |
| `_flag_unpaid` j2.py:13577 | an item with check `real-run` is never UNPAID (FR-85) |

Nothing in D1 refers to this table.

## Alternatives considered
- **Pass every check that did not run (bug 1).** Rejected: a missing file or a browser that is not there would pass. Only shape decides.
- **Reuse `corrected_check` whole at the gate.** Rejected: its facts reading passes "₹500" on "$500" (FR-10), its heading strip plus `md_section`'s prefix match (j2.py:1591) passes "Cross section" on "Cross-team work" (FR-11), and its None hides a repaired failure.
- **A read at every resume in `_run` (bug 2, impact 2b).** Rejected by the owner (two replies only) and adds a call.
- **Re-enter `_identity_limit` for FR-32.** Rejected: one more model call.
- **Negation words in the patterns (bug 3).** Rejected: a keyword rule.
- **Keep `real_run_item_ok` in memory and patch each writer (bug 4).** Rejected: a follow-up has no memory, only rows; two truths are what hid the failure.
- **Make D1's receipt replace the item's own check.** Rejected: a receipt would pass a failing test.

## Components
`sutra_app/engine/j2.py`, `j2_realization.py` (derived: `scripts/vendor_j2.py` edits), `sutra_app/engine/rehydrate.py` (Sutra's own), `sutra_app/engine/VENDORED.md`, `docs/DECISIONS.md`, `docs/diagram/decisions.json`, `tests/engine/test_engine_patches.py`, `test_engine_vendor.py`, goldens. `j2_send.py` needs no edit (`detect_deeds` keeps its place). Prompt, role and template files: none.

## Data model
No schema change. `deliverables.json` `plan.sends` (open object, library/records.py:427). `goal.item_checks` values stay `{type, target, expect}`. `decisions[].left_out` exists today. D2 only adds one ordinary `item_checks` entry.

## Interfaces
Reply fields: Identity `drop_stages: [str]` (conditional); planner `sends: [str]`. A missing, wrong-typed or unknown value means none. Public Python signatures of `J2Run` that the host calls do not change; `deliverable_mocks` and `_real_run_items` gain an optional argument.

## Sequence diagrams
```mermaid
sequenceDiagram
  participant A as Audit
  participant G as _item_check_gate
  participant R as repaired_checks
  A->>G: row PASS
  G->>G: run recorded check
  alt passes
    G->>G: receipt rule
  else fails
    G->>R: type, target, template
    alt repair found
      G->>G: run repair (decides)
    else malformed
      G-->>A: PASS_WITH_WARNING
    else valid but wrong
      G-->>A: BLOCKED_BY_EVIDENCE
    end
  end
```
```mermaid
sequenceDiagram
  participant U as Requester
  participant I as Identity
  participant C as code
  U->>C: typed answer
  C->>I: prompt with stages still to make
  I-->>C: drop_stages, decision
  C->>C: _drop_stages (needs, refusals)
  C->>U: left out / refused and why
  C->>C: decision on the new list, or ask again with new options
```
```mermaid
sequenceDiagram
  participant P as Adaptation
  participant V as _register
  participant J as _identity_audit
  participant X as real run
  P->>V: checks [45], covered by a done workflow
  V-->>P: registered
  J->>X: once everything else is workable
  X->>X: exit, expect, Audit; one row
  X-->>J: latest row decides with item 45's own check
```

## Cross-cutting
- Errors: closed (NFR-5). Logging: events `item_check`, `check_target`, `drop_stages`, `sends`. No secrets touched.
- Calls: none added; a registered real run makes its usual ones.
- Old runs: files open as before. A follow-up is a new run over old rows and an old charter: gate repair and `_receipt` read them.

### Interactions
- 1 and 4 share `_item_check_gate`: the receipt rule runs on both pass paths (recorded and repaired); the warning path is closed to real-run items and, for an own-check item, also yields to a failed receipt (FR-71).
- 2 and 3 share the stage list: `_plan_stages` builds it, `_drop_stages` shortens it, `_auto_reuse_pick` keeps deeds that are still in it.
- 1, 2, 3 share one golden re-record. 4 changes a prompt only when a real run checks an own-check item (no golden has one).

## Rollout and rollback
One branch, uncommitted until the owner says so. Rollback: revert the commits; run files stay readable. D2 can be struck by not doing its two steps. Q-4 is one line. Beta install only when the owner asks.

## Test strategy
New tests at the end of `tests/engine/test_engine_patches.py` (its fixtures `make_run`, `site_run`, `p31`, `sort_run`, `j2ft`, `intake` and `blocked_prd` live there), named `test_p54_<part>_...`, so `-k p54_check`, `p54_stage`, `p54_send`, `p54_run`, `p54_item` select a part. Made-up data only; edited with the Edit tool only. Rehydrate prefix test in `test_engine_rehydrate_chain.py`. Unit: shapes and repairs, needs, receipts. Integration: scripted chains. Guards: rows of the spec's matrix marked "guard" pass before and after. No network, no model.

## Traceability
| requirement | component | test (spec matrix) |
|---|---|---|
| FR-1, 2, 3 | `target_ok`, gate, `_run_item_check` | T3, T4, T5 |
| FR-4, 5, 6 | `repaired_checks`, gate | T1, T2, T6 |
| FR-7, 8, 9 | gate, `TARGET_NEEDS` | T3, T4 |
| FR-10, 11 | `repaired_checks` (facts never; exact names) | T5 |
| FR-12, 13, 14, 15 | intake prompt, `_item_checks_from`, `_stamp_check` | T7, T8 |
| FR-16 | `loose_heading` | existing atom tests |
| FR-20, 21, 22, 27, 28, 29 | `_removable`, `_stage_fmt`, `_hear_stages` | T9, T11, T14 |
| FR-23, 24, 25 | `_stage_needs`, `_drop_stages` | T12 |
| FR-26, 31, 34, 36 | `_drop_stages` | T9, T13 |
| FR-30, 32 | `_identity_hears_requester`, `_stage_opts` | T10, T15 |
| FR-33 | `_auto_reuse_pick` | T16 |
| FR-35 | `_write_doc`, rehydrate.py | T17 |
| FR-37, 38 | `_hear_stages` | T18 |
| FR-39 | `_stage_decision` | existing + T12 (a refusal at the gate) |
| FR-50, 51, 52, 53, 54, 55, 57 | planner format, `_deliverables`, `_plan_stages` | T19, T20, T21 |
| FR-56 | `_deliverables` | T22 |
| FR-60, 61, 62, 72 | `_register`, `_cover_conflict` | T23, T26, T27 |
| FR-63, 64, 65, 71 | `_receipt`, gate, `_real_run_items` | T23, T24, T25, T33 |
| FR-66, 67 | `_judge_real_run`, `_real_run_note` | T32 |
| FR-68, 69 | `_receipt`, `_real_run_open`, `_real_run_once` | T28, T29, T30 |
| FR-70 | unchanged code | T31, existing P46 and P51 tests |
| FR-80, 81, 82, 83, 86 | `_real_run_finding`, `_register` | T34 to T37 |
| FR-84, 85 | `_owned_items`, `_flag_unpaid` | T38 |
| NFR-1, 2, 3 | all | goldens, call counts (T8, T14), T32, `plan_fmt` |
| NFR-4 | none | library tests |
| NFR-5 | gate, `_stage_needs` | T4 (raising check), T12 (unreadable plan) |
| NFR-6 | all | tests/test_ownership.py |

## Decisions
- **A-1 One truth for receipts.** Context: memory and rows disagreed. Decision: the latest row of receipts.jsonl. Consequence: three pinned asserts on `real_run_item_ok` change (test_engine_patches.py:3097, 3124, 3737).
- **A-2 Pending means "a run is still to come".** Consequence: a replacement's run starts by itself; an older failed receipt waits for it at the gate, never at "Done:".
- **A-3 One words table for targets.** Consequence: prompt, refusal and warning always agree.
- **A-4 Amend earlier Edits.** `apply_edits` (vendor_j2.py:3927) requires every earlier `new` to survive. Lines inside P22, P30, P31, P33, P46, P51 text are changed in those Edits, with a `P54 (D470)` comment; new code gets P54 Edits.
- **A-5 The tree is not regenerated.** `vendor_j2.py` with `--dest` the checkout would delete the agent document types and undo direct edits (baseline: 25 `--check` problems). `j2.py` is edited by hand to match; the proof is that the diff between a derivation and the tree has the same hunks as before.

## Risks
| risk | handling |
|---|---|
| goldens: `prd` and `design_docs` are red on 0c4b9dfc; a blind re-record would pin "Stopped" | re-record only green scenarios; report the two to the owner; they cover the changed document prompts, so those are covered by the new prompt tests instead |
| 3 vendor tests red on 0c4b9dfc | baseline kept; only the patch-table test changes |
| FR-38's line appears after typed answers in every chain; old tests may read the last chat message | run engine_gate.sh after each stage step |
| the planner may list a send nobody asked for, or miss one | dry-run by default; FR-38 shows it; FR-20 removes it |
| `inputs_from` links more than a person would (evidence run: the app's runbook reads the HLD's workflow) | settled strict; the reason is shown |
| a malformed check in a repeated charter costs one refusal each change request | at most one extra intake per change, as today's refusals |
| merge with D468/P52, D469/P53 in the same vendored file | merge main last, redo the derivation and renumber |
| a real run on an own-check item can fail an item whose test passes (Q-4) | the one-line switch |

## Proposed cuts
Owner, 2026-11-30: accepted are FR-6, FR-32 (shorter option list), FR-86 merged into FR-80, and acceptance-only for FR-26, 34, 54 to 57, 62, 72. Not taken: the change-request half of FR-20/21 stays, FR-4 (d) stays, D2 is in. `stop_here` is not needed after the FR-32 cut.

| FR | proposal | saves | why it is safe |
|---|---|---|---|
| FR-20, FR-21 (change request half) | hear a removal only in answers | a branch in `_removable`, the FR-36 exception | after "done" later stages exist only when a run was stopped early; a new run's brief covers it. The owner named the intake reply, not change requests |
| FR-6 | do not write the repaired check back at the gate | 4 lines | FR-13 stores it at the stamp; only a follow-up of an older charter reaches this, and the gate repairs it again each time |
| FR-4 (d) | drop lists of headings | about 4 lines | then a list is malformed and passes with a warning; weaker, so not recommended |
| FR-32 | ask again without the stop option and without stage words, instead of rebuilding | about 8 lines | the options must match the list; a shorter list does too |
| FR-86 | merge into FR-80 (same test) | text only | no code of its own |
| FR-26, 34, 54, 55, 56, 57, 62, 72 | keep as acceptance only | text only | no code needed |
| D2 | strike | about 60 lines and 5 tests | D1 stands alone; the message-242 shape stays refused |
Not proposed: FR-65 to FR-69 and FR-23 to FR-30 are safety limits.
