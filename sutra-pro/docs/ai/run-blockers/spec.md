# Spec: run blockers (check target labels, removed stages, send stages from a mention, a real run refused by coverage)
Status: Refined, cuts accepted   |   Task: run-blockers   |   Date: 2026-11-30

Paths are relative to `sutra-pro/`. `j2.py` means `sutra_app/engine/j2.py`. Line numbers are those of commit 0c4b9dfc. `D<next>` and `P<next>` are placeholders: D468/P52 (SUT-21) and D469/P53 (a runenv fix) are taken, so this change takes the next free numbers at merge, checked against main then. The code needs a real number to run (`_pnum`, vendor_j2.py:4094), so the working copy uses the provisional D470/P54.

## Problem
Four faults stopped or misled one beta run (evidence in `impact.md`).

1. A done-when item's recorded check had a target that no document can satisfy (`ids-unique` with target "Requirements"). Code turned Audit's pass into a block, the same failure came back, and the run paused. No agent could correct the target.
2. The Requester asked for a stage to be removed. Identity said it was removed, but no reply field can change the list of stages. The stage stayed in the plan and in every later option.
3. A send stage is decided by word patterns over the brief. "Don't send Slack messages" created one.
4. The Requester authorised a real run. Code refused it because a finished workflow covers the item its checks named, and refused it again with no item named. No shape of the proposal could register (impact.md, Bug 4).

## Goals
- G-1. A check that the text passes is never blocked because of how the check's target is written.
- G-2. A stage the Requester removes leaves the plan and every list made from the plan.
- G-3. A send stage exists only when the planner, having read the brief, lists it.
- G-4. A finished workflow's coverage never stops a later real run, and a real run's receipt can decide the items it checks. A receipt never marks a failing check as passed.

## Non-goals
- No new keyword list, phrase pattern or negation rule.
- No change to the planner's choice of a PRD, HLD and LLD (follow-up in `impact.md`).
- No repair of a run that started before this change. No change to files of existing runs.
- No removal of a stage through any answer other than the two Identity paths named in FR-20.
- No adding of a stage by an answer, and no undo of a removal within the run.
- No code proof that a real run is read-only. The folder, secret file, host and `expect` rules stay as they are.
- No new approval step before a real run (D452: a planned real run runs unasked), and no second run of a workflow that has a receipt.
- No real-run field in the document templates, and no new charter items for requirements the documents list (impact 4c).
- Items in "Sibling flaws" marked out of scope.

## User scenarios
- S-1. Identity records `ids-unique` with target "Requirements". The agent PRD's Requirements section numbers its items R1 to R45. The item passes and the run does not pause. A charter recorded after this change says "R" from the start (FR-13).
- S-2. At the "keep or drop" question the Requester types "Keep them. Remove the test Slack message stage." The stage is gone from the plan, the live view and every later question.
- S-3. The Requester asks to remove the LLD while the app, planned from the LLD, stays. Nothing is removed, and the answer says that the app still needs the LLD.
- S-4. The brief says "Don't send Slack messages" and describes an agent that posts a Slack digest. No send stage is created and no message about sends is shown.
- S-5. The brief says "Email me the finished PRD." The planner lists the send and the stage runs after the documents, as today.
- S-6. The application is built and its tests pass. The Requester creates the folder and says "go ahead". Adaptation proposes a workflow with a real run that checks an item a done workflow covers. It registers, runs once, and its receipt counts for that item.
- S-7 (D2, pending the owner). The same, when no item is about the live check: the open audit finding the proposal fixes becomes an item that the receipt decides.

## Current behaviour
Check targets
- The intake prompt gives the shape of `item_checks` but no target meaning (j2.py:6648). `_item_checks_from` looks only at `type` (j2.py:11213). `_stamp_check` only tests that each item has a row (j2.py:6852).
- `_item_check_gate` turns any result other than True into BLOCKED_BY_EVIDENCE (j2.py:11377). An atom's check has a shape rule (`check_problems`, j2.py:1350) and a repair (`corrected_check`, j2.py:1765, used at j2.py:8955 and :13154). An item's check has neither.
- `corrected_check` returns None both when there is nothing to repair and when the repaired check fails on its merits (j2.py:1765-1790).
- A second refusal for an item without a check asks the Requester (j2.py:6814-6822). `PASS_WITH_WARNING` already counts as a pass (j2.py:13276), is counted as a warning in the report (j2.py:13740) and has a page label, "passed with a warning" (ui/pages/j2_ui.html:509).

Stages
- `self.stages` is set in `_plan_stages` (j2.py:5678). `_stage_decision` removes stages (j2.py:5959-5961), but only from the not-enough-money question. `_auto_reuse_pick` is a third writer: it rebuilds the list from a run template (j2.py:4054-4060).
- Options and messages read `self.stages` (j2.py:7424-7459, :7187-7198, :5828 on). A re-asked question repeats the stored options (`_reask`, j2.py:5908).
- With more than one stage, version files carry the prefix `<kind>-` (j2.py:5681, :6001). `_write_doc` (j2.py:11870) and `rehydrate.py:290` work the prefix out again from the current number of stages, so a shorter list gives a different prefix. `_stage_decision`'s removal has this fault today.
- `depends_on` for agent_hld and agent_lld is declared in `artifacts/types.json`. A type the planner makes up has `depends_on: []` (j2_types.py:547, :555). A page has `after` but empty `needs` (j2_realization.py:284-286). In the evidence run `pulse_app` has no declared need, but its planned workflows take input from workflows that serve agent_prd, agent_hld and agent_lld (`deliverables.json`, `plan.workflows[].serves` and `.inputs_from`).

Sends
- `_plan_stages` calls `j2_send.detect_deeds` on the brief and answers (j2.py:5661; patterns at j2_send.py:31-40). The planner's reply has no field for sends (j2_realization.py:558).
- A run template used in part calls no planner. A whole template, and a template that names nothing buildable, call `_deliverables` (j2.py:4099-4108).

Real runs
- `_register` counts items of running and done workflows as covered (j2.py:9926) and refuses a real run that checks one (`_cover_conflict`, j2.py:10147, text at :10163-10166). Empty `checks` are refused (j2.py:10061). A done workflow cannot be superseded (`_supersede`, j2.py:10185).
- In the evidence run every one of the 45 items is covered by a done workflow and none has check `real-run`. Item 45 is "The test tests/run_all.py passes when code runs it" and passes by code's rerun. Message 231 refused `checks: [45]`, message 244 refused `checks: []`. The live check was finding F-46, an extra issue with no item.
- A registered real run's items leave `workable` while pending (`after_real_run`, j2.py:13329, :3423), and leave `_open_items` and `_blocked_items`, whatever check the item has (j2.py:11287, :11308).
- `_real_run_open` and `_run_item_check` use `any(...)` over all real runs of an item (j2.py:6273-6285, :11357), and `real_run_item_ok` keeps an older True when a later run exits non-zero or stops before Audit. An earlier pass can hide a later failure. In one process an `expect` mismatch or NEEDS_REVISION is not hidden (j2.py:6333, :6358 write False); in a follow-up, which has only the copied rows, they are hidden too.
- A replacement's real run cannot start by itself. `_real_run_items(pending=True)` drops an item that has any receipt (j2.py:6156), so after W-1's receipt failed, W-2's item is no longer masked, the gate blocks it (j2.py:11357), `held` is not empty and `_identity_audit` (j2.py:7621) never runs W-2. The pinned test (:2996) calls `_real_run_next` itself.
- `_real_run_once` rewrites the rows of every item whose real run has a receipt, not only its own items (j2.py:6360-6369). An item it did not judge gets this run's overall result, so a passing run can mark another run's failed item PASS in the audit row, and a failing run the reverse.
- The notes to Audit and Identity say these items are "decided only by the real run's receipt" (`_real_run_note`, j2.py:6240).

## Functional requirements

### A. Check targets
- FR-1. The engine decides "malformed" from the check (`type`, `target`, `expect`) and the output type's own declared data only. It never reads the built text, the item's wording or the brief to decide it. A check is malformed when no build of that type could satisfy it, as in this table. Everything else that does not pass is "valid but wrong".

| type | malformed | valid, so a non-pass still blocks |
|---|---|---|
| `ids-unique` | target is not a string of 1 to 3 capital letters (the atom rule, j2.py:1381) | a capital prefix the document does not use, duplicate ids, no ids |
| `heading-present` | target, after `heading_target`, is empty, or is neither a string nor a list of non-empty strings | a heading that is not in the document |
| `section-not-empty` | the same as heading-present. `expect: null` is valid and means 1 word | a missing heading, too few words |
| `facts-present` | target is null, blank, an empty list, or a list with a member that is not a non-blank string or a number | any fact not in the text |
| `file-exists` | target is not a non-blank string, or is absolute or leaves the output folder | a file that is not there ("menu.html") |
| `test-passed` | target (or the first member of a list) is not a non-blank string, or is absolute or leaves the output folder | a missing or failing test, a form with no runner |
| `grep-count`, `element-count` | target is not a string, or nothing is left after its leading `#` and `.`; or `expect` is not read as 0 or more by `as_int`, the reader `run_check` itself uses (j2.py:290; text such as "5" counts, null and words do not) | any other count |
| `named-test` | target is not one of `NAMED_TESTS` (j2.py:435) | the named test fails |
| `tap-targets` | target is not a non-blank string | no match, small targets, no browser |
| `behavior-steps` | target is not a non-empty list, has more steps than `j2_check.MAX_STEPS`, or has a step `j2_check.parse_step` refuses | any step that fails, no browser |
| `real-run`, `render-check` | never (they read no target) | not run, or not passed |

- FR-2. An item with no recorded check is not malformed. It blocks as today.
- FR-3. The gate first runs the check as recorded. If it passes, the item passes as today, with no warning. A check whose shape makes the runner raise (for example `test-passed` with an empty list) counts as not run; it never stops the run.
- FR-4. If it does not pass, the gate tries a repair. The repairs are only these:
  (a) for a type whose target is one string, a list with exactly one string is read as that string;
  (b) for a malformed `ids-unique`, the target is read as heading text and compared for equality, ignoring case and spacing, with the section names of the output type's own template. When exactly one section matches and declares exactly one id prefix (its `ids_sequential` rule), that prefix is the target. The loose reading `corrected_check` already does (markdown marks, trailing punctuation, trailing "section" or "heading") may be used, but only when its result equals a declared section name;
  (c) for a heading type, the same loose reading, under the same condition;
  (d) for a heading type whose target is a list of strings, each member is checked with the same type and `expect`, and all must pass.
- FR-5. When a repair exists, the repaired check's result decides. It passes: Audit's verdict stands. It fails: the item is BLOCKED_BY_EVIDENCE with the repaired check's evidence (for example a duplicate R2 under target "Requirements"). A repair that fails never falls through to FR-7.
- FR-6. CUT (owner, 2026-11-30). The gate does not write the repaired check back: it repairs again at each audit, and an event names the old and the new target. FR-13 stores the repair when the charter is recorded.
- FR-7. When the check is malformed and has no repair, Audit's pass stands and the row's verdict becomes `PASS_WITH_WARNING`. A row Audit did not pass is untouched. `to_be_confirmed` rows are untouched.
- FR-8. The FR-7 warning says, in plain words: the item's number and text, the check type, the recorded target (and `expect` for the two counting types), that code could not run this check because of how it is written, what that type needs, and that the pass rests on Audit's reading alone.
- FR-9. The warning is shown in: the audit row's note in `audits.json` (with Audit's own note kept), the audit tally line as `PASS_WITH_WARNING`, one chat line by `system` marked as a warning, and an event. The report counts it as a warning. The chat line is posted once per item per stage, not again at each audit.
- FR-10. The gate does not repair `facts-present`. `corrected_check`'s reading of facts drops every character that is not a-z or 0-9, so a missing "₹500" passes on "$500" and a missing "1.5" passes on "15". A fact not in the text blocks. Atoms keep their present behaviour.
- FR-11. Repair (c) never removes a word that leaves something other than a declared section name. Target "Cross section" in a document with only "Cross-team work" stays blocked.
- FR-12. Identity's intake prompt says what `target` and `expect` mean for each type it offers for that output type, and lists the declared id prefix of each section when the type offers `ids-unique`.
- FR-13. When the charter is recorded, each check is tested with FR-1. A repair under FR-4 (a), (b) or (c) that needs no document is applied at once and recorded. A check that stays malformed is refused: the charter is rejected and Identity is told the item's number, the type, the target it gave, and what the type needs.
- FR-14. After the second refusal, an item whose only fault is a malformed check keeps it as recorded, the run goes on without asking the Requester, and FR-7 applies at the gate. An item with no check or a type that is not allowed still asks the Requester, as today.
- FR-15. Checks kept from the charter before a change request go through the same gate rules.
- FR-16. Atom checks are unchanged: for every type other than `ids-unique`, the two present users of `corrected_check` get the same results as before.

### B. Removed stages
- FR-20. A stage can be removed by the Requester's words through exactly two replies: `_identity_intake` (when it carries the Requester's answer or a change request) and `_identity_hears_requester`. Both carry one shared reply field `drop_stages`, a list of stage keys, and both use the one helper `_drop_stages`. `_stage_decision`'s removal uses the same helper.
- FR-21. When there are later stages, those two prompts list each one by key and in words, and say that the field holds only stages the Requester asked to remove from this run. With no later stage, or no answer, the field and the list are not in the prompt.
- FR-22. Only a stage after the running one, not started, can be removed. A key that is the running or a finished stage, or that is unknown, is ignored with an event. A reply whose field is not a list of strings counts as empty. A key given twice counts once.
- FR-23. A requested stage is refused when a later stage that stays needs it. Stage B needs document D when D is in B's declared `depends_on`, or when the run's own plan (`deliverables.json`) has a workflow serving B that takes input from a workflow serving D. A send stage needs no particular document.
- FR-24. The set is settled as a whole: needs of stages removed in the same reply do not count, and refusals repeat until nothing changes. Asking for the LLD and the app together removes both. Asking for the HLD and LLD while the app stays refuses both. A send asked for in the same reply is still removed.
- FR-25. A refusal is said by code in one chat line: which stage was not removed, which stage needs it, and what that stage needs from it (the document, in words). It asks no new question by itself.
- FR-26. Removing every later stage is allowed. The running stage finishes and the run ends as a run whose last stage is done.
- FR-27. A bare option pick (`ONLY_PICK`), an answer that is exactly one offered option's text, and any answer "Decide for me" gives remove nothing, whatever the field holds.
- FR-28. An answer to a dollar question (P51, D467) is read by code and removes nothing through these paths. No model call is added for it. The card's own "Leave out" option works as today.
- FR-29. The field is applied as soon as the reply is read: before the decision is acted on, before Identity asks further questions, and before a charter is refused and sent back.
- FR-30. A stage removal is never by itself the "leave out failing items" decision. When stages were asked for, `decision` is drop, and no item is named, the decision counts as not given and the question is asked again.
- FR-31. After a removal, the stage is in none of these: `self.stages`, `self.docset`, the live view (`live.json`, the snapshot's stages), the options and text code writes for every later question (including a question asked again after the removal), the "go on with", "then the team goes on with" and "Not made" lines, the stage funding question and its sum, the run card, `summary.json` `design_documents`, the report, and a follow-up's restored state.
- FR-32. CUT to (owner, 2026-11-30): a question asked again after a removal is asked with the shorter option list: without the option that stops the whole run, and without stage words in the others. The choices and numbers match the shown options. Nothing is rebuilt from the stages.
- FR-33. A run template picked after the charter (`_auto_reuse_pick`) never puts a removed stage back.
- FR-34. A removed stage never starts: no charter, workflow, model call, send, receipt or archive for it.
- FR-35. All version files of one document in one run keep one prefix, whatever the number of stages left. After a removal leaves one stage, a later write, the live view and a follow-up (`rehydrate.py`) use the same prefix as the files already written.
- FR-36. The removal is recorded in the run's decision (`left_out`: the keys really removed). A change request answers no question and has no decision of its own, so its removal is recorded by the event and the chat line only. `deliverables.json` is not changed: it is the record of what the planner chose.
- FR-37. What the Requester reads about a removal is written by code from what was done. When `drop_stages` is not empty, code's words replace Identity's `to_requester`, `say` and `to_agents` text about the answer: what was left out, what was refused and why, and what is still to make.
- FR-38. When the answer was typed, later stages exist and `drop_stages` is empty, code adds one line to the Requester saying which stages are still to be made. A sentence by Identity that claims a removal is therefore never shown without code's true list beside it. The prompt also says that Identity never announces a removal itself. No word of Identity's text is read (see Q-1).
- FR-39. `_stage_decision` keeps its other behaviour (add and leave out together, ship, a started stage). A removal there that FR-23 refuses in full is asked again with the reason.

### C. Sends
- FR-50. The planner's reply (first plan and every revision) carries `sends`: a list of `"send_email"` and/or `"send_slack_message"`. The final plan's value counts.
- FR-51. A missing field, a value that is not a list, a reply that could not be read, and any other entry (including `milestone_email`) mean no send. An unknown entry is ignored with an event. Duplicates count once. The order is email, then Slack.
- FR-52. The planner is told, in one rule: list a send only when the Requester asks that a finished document of this run be sent to them by email or Slack. What the built product will do is not a send of this run, and a sentence that forbids sending is not one.
- FR-53. With a live planner, no code reads the brief's words to decide a send. `detect_deeds` is used only by the offline mock planner, when the test does not state `sends`.
- FR-54. Stage order is unchanged: documents, then sends, then pages and folders.
- FR-55. "A send needs a document to send" and "You named a different address" are posted only when the planner listed that send. A brief that only mentions Slack or email gets neither.
- FR-56. Run template paths: used in part (no planner), no send. Whole template, and template that names nothing buildable (planner called), the planner's `sends`. When that planner named nothing buildable and the template's stages still stand, no send. Auto-reuse keeps the sends already in the list and adds none.
- FR-57. `single` outputs and runs with no document have no send stage, as today.

### D. Real runs and finished coverage

**D1, required (the user's rule; impact 4a).** "Own check" means a recorded item check of any type other than `real-run` (test-passed, file-exists, facts-present, render-check, and so on). A "real-run item" has check `real-run` or no recorded check.

- FR-60. An item covered by one or more `done` workflows does not stop a real run whose `checks` names it from registering. The proposal still passes every other test: folder and command, `expect`, secret files, hosts, and valid item numbers.
- FR-61. An item covered by a `running` workflow is still refused, with today's reason. An item of a `registered` or `held` workflow keeps today's reason and advice. An item in the proposal's own `covers`, or in another proposal's `covers` of the same batch, keeps today's refusals.
- FR-62. Empty `checks` are refused as today, unless D2 applies.
- FR-63. For a real-run item, the latest receipt decides the verdict, as today: ran, exit 0, `expect` matched, and Audit passed the item with evidence.
- FR-64. For an item with an own check, the receipt is an extra condition and never a substitute. The item passes only when Audit passed it on the latest audit, its own check passes, and the latest receipt that checks it passes (the same four conditions as FR-63). When the receipt does not pass, the item does not pass, and the row says that the receipt failed and why. When its own check fails, a passing receipt changes nothing. This is an interpretation of "able to satisfy it", chosen so that a receipt cannot mark a failing test as passed.
- FR-65. While a real run is pending, only real-run items leave the workable decision, the open items and the blocked items. An item with an own check stays in all of them, so the real run starts only when that check passes, as for any other item. An item is pending when a real run that checks it is still to come: its workflow is registered, held, running or done and has no receipt; or no receipt for the item exists at all (as today). A receipt of an earlier workflow does not end pending while a later one is to come; without this a replacement's real run never starts (Current behaviour).
- FR-66. Audit's reading of a real run's output for an item with an own check asks whether the output shows the run did what its `why` says, and says that code runs the item's own check separately. For real-run items the prompt is unchanged. Without this, FR-64 would ask a mailbox check's output to prove that the tests pass.
- FR-67. The note about planned real runs shown to Audit and Identity says, for an item with an own check, that both its check and the receipt must pass. For real-run items it is unchanged.
- FR-68. The latest receipt for an item decides, in `receipts.jsonl` order, across workflows and in a follow-up's copied rows. A row that did not start, exited non-zero, did not match `expect`, was not judged (budget) or has no finding for the item is a receipt that did not pass. It overrules every earlier pass. A later pass overrules an earlier failure (D434 stays).
- FR-69. A real run writes verdicts only to the rows of the items it checks. A run the budget stopped before Audit judged it writes no audit row: the outcome names it at once, and the next audit's gate fails the item.
- FR-70. These limits hold unchanged: each workflow's real run runs at most once, also across follow-ups, except the judging of an unjudged run after a raise (P51); an answer of the Requester never confirms a real-run check (P43); the dollar limit before each call and process (D467); the folder, secret, host and `expect` rules. A run stopped before Audit judged it is not passed.
- FR-71. `_item_check_gate` applies FR-63 and FR-64 at every later audit, so a new audit cannot restore an item the latest receipt failed. While a newer real run of the item is pending (FR-65) the gate does not apply the older receipt; "Done:" stays closed by `_real_run_open` until the newer run passes. The pass-with-warning rule (FR-7) never applies to a real-run item, and never lets an item pass whose receipt did not pass.
- FR-72. Registering, refusing and running are shown in the chat and events as today. A done workflow's status, cost and coverage are not changed by a real run that checks its item.

**D2, ACCEPTED (Q-3 yes; impact 4b).** These requirements stand alone: striking FR-80 to FR-86, AC-80 to AC-84, T34 to T38 and Q-3 leaves D1 complete. Why D2 exists: D1 alone lets the message-229 shape (`checks: [45]`, fixes F-46) register. It does not let the message-242 shape (`checks: []`) register, and the live check still has no item of its own, so its verdict hangs on the test item.

- FR-80. A proposal qualifies when it carries a `real_run` whose `checks` is empty, or names only items with an own check that done workflows cover, and its `fixes` name exactly one open finding of the latest audit that has no done-when item (an extra issue, verdict neither PASS nor PASS_WITH_WARNING, non-blank criterion that is not already an item's text). Code reads fields only, never words.
- FR-81. When the proposal passes every other registration test, and only then, code appends the finding's `criterion` to `done_when` and `charter_items`, with check `{"type": "real-run", "target": null}`, saves the charter, records it in an event with the finding's id, and says in one chat line that the item was added from that finding. A refused proposal adds nothing. A proposal adds at most one item.
- FR-82. The registered real run's `checks` is then only the new item. Items with an own check that the proposal named are taken out, and the same chat line says so. The reason: the live check's output says nothing about the test suite, item 45 already has a check that code runs, and leaving 45 in would fail a passing test item on a subject it is not about. D1 (FR-64) therefore applies to such items only when FR-80 does not.
- FR-83. With two or more findings that qualify in `fixes`, the proposal is refused with the reason and asked to name one. With none and empty `checks`, today's refusal stands and names this way on.
- FR-84. The new item's number is never read as an older finding's id. Workflows that fixed an extra issue with the same F-number do not own the new item, and a later extra issue gets a number above it.
- FR-85. The item is decided by its receipt alone (FR-63). It is not unpaid (`_flag_unpaid`), not a builder's open item, and it holds "Done:" until its receipt passes. (The plan check R1 of `_doc_plan_gaps`, j2.py:9066, is for documents only, which have no real run; `j2_realization`'s R1 runs when a plan is made, before the item exists. A later change request plans it as it plans any real-run item today.)
- FR-86. MERGED into FR-80 (owner, 2026-11-30): "not already an item's text" keeps a finding from being added twice, and FR-1 accepts `real-run` with a null target.

## Non-functional requirements
- NFR-1. No model call is added on any path. A real run that now registers makes the calls any real run makes. A run with no malformed check, no removal and no send has the same number of calls as before.
- NFR-2. No keyword list, phrase pattern or stop word is added. The only words code compares are declared data: section names, id prefixes, type keys, stage keys.
- NFR-3. Prompt changes are limited to: Identity's intake format (FR-12, FR-21), `_identity_hears_requester`'s format (FR-21), the planner's format and type text (FR-50, FR-52), and, only when a real run checks an item with an own check, Audit's reading after a real run (FR-66) and the planned-real-run note (FR-67). `artifacts/real_run.md`, `templates/atom_rules.md` and the agent roles are not changed: none of them says that a done workflow's coverage blocks a real run. Every other prompt is byte-identical. `plan_fmt()` without types is unchanged. The charter and change prompts carry no `drop_stages` text when there are no later stages.
- NFR-4. Files of earlier runs open as before. `sends` and `drop_stages` need no library model change (`deliverables.json` is an open object, library/records.py:427; `drop_stages` is a reply field, not a charter key).
- NFR-5. Fail closed: an exception in the repair leaves the block in place; an exception while working out needs (FR-23) refuses the removal of a document.
- NFR-6. No owner name and no absolute home path in any file under `sutra-pro/` (tests/test_ownership.py).

## Acceptance criteria
- AC-1 (FR-3 to FR-6). Given an agent_prd run, item T with `ids-unique` / "Requirements", and a document whose Requirements section defines R1 and R2, when Audit passes T, then the row passes with no warning (nothing is written back: FR-6 is cut).
- AC-2 (FR-5). Given the same check and a document with R2 twice, or with no ids, then T is BLOCKED_BY_EVIDENCE and the evidence names prefix R.
- AC-3 (FR-7 to FR-9). Given `ids-unique` / "All numbers" (no such section), when Audit passes T, then T is `PASS_WITH_WARNING`, does not block, and the note, one chat warning and one event hold the FR-8 content. A second audit adds no chat line.
- AC-4 (FR-1). For each row of the FR-1 table, one malformed and one valid-but-wrong check: the malformed one gives AC-3's result, the other blocks. "menu.html", prefix "Q" in a document with R ids, and a heading that is not there all block.
- AC-5 (FR-10, FR-11). "₹500" against "$500", "1.5" against "15", and "Cross section" against "Cross-team work" all block.
- AC-6 (FR-4 c, d). `section-not-empty` / "Requirements section" passes on a filled Requirements section. A list of two headings passes only when both pass.
- AC-7 (FR-12, FR-13). The intake prompt states each offered type's target meaning. A charter with "All numbers" is refused once with the item, type, target and need. A charter with "Requirements" is accepted at once and stores "R".
- AC-8 (FR-14). Refused twice for the malformed target only: work starts and nobody is asked. Refused twice for a missing check: the Requester is asked, as in tests/engine/test_engine_host.py:456.
- AC-9 (FR-16). The atom tests of `corrected_check` and `check_problems` pass unchanged.
- AC-10 (G-1). A scripted chain with the AC-1 charter reaches the next stage with no `limit` pause.
- AC-20 (FR-20, 22, 29, 31, 34). Chain of documents and a send, paused at `charter_drop`. The answer "Keep them. Remove the test email stage." with reply `drop_stages: ["send_email"]`: `send_email` is in no place of FR-31, and no deed receipt exists at the end.
- AC-21 (FR-31, 32). The same at a `limit` pause with a typed answer that names no option: the question is asked again with the shorter option list, no option names a stage, and "Option 2" then does what the new option 2 says.
- AC-22 (FR-22). Running stage, finished stage, unknown key, and a string instead of a list: the stage list is unchanged and no error is raised.
- AC-23 (FR-23 to 25). With the evidence run's plan shape: LLD alone is refused, naming the app; LLD and app are both removed; HLD and LLD are both refused; LLD and send removes only the send. With no plan, `depends_on` alone decides.
- AC-24 (FR-26). All later stages removed: the running document finishes and the run ends, with no mention of them.
- AC-25 (FR-27, FR-28). "Option 3", the option's exact text, a "Decide for me" pick, and "$5" on a dollar question, each with a scripted reply that holds `drop_stages`: nothing is removed. For the dollar answer no model call is made.
- AC-26 (FR-30). `decision: drop`, no items, one stage: the stage is removed, no done-when item is, and the question is asked again.
- AC-27 (FR-33). Auto-reuse picks a template whose stages include the removed one: it stays out.
- AC-28 (FR-35). Two stages, the second removed: the next version of the document and a rehydrated follow-up use the first prefix, and all versions are found.
- AC-29 (FR-37, FR-38). Identity's scripted text claims a removal. With the field empty, the Requester's chat holds code's list of the stages still to make, with the stage in it. With an unknown or refused key, Identity's text is not shown.
- AC-30 (FR-36, FR-39). `decisions[-1].left_out` holds only the removed keys; `deliverables.json` is unchanged; the existing `_stage_decision` tests pass.
- AC-40 (FR-50, 51, 53, 55). Brief with "Don't send Slack messages or emails" and "the agent sends me a Slack digest", a document chain, and a planner reply without `sends`: no send stage and no send message. `detect_deeds` made to raise is never called outside the mock planner.
- AC-41 (FR-51, FR-54). `sends: ["send_slack_message", "send_email", "send_email", "milestone_email", "fax"]`: the stages are documents, email, Slack, page. A string or null gives none.
- AC-42 (FR-50). `sends` in a first plan that is revised without it: none. Added by the revision: present.
- AC-43 (FR-56). One test for each of the four template paths.
- AC-44 (NFR-3). The planner's prompt holds the FR-52 rule, and `plan_fmt()` without types is unchanged.
- AC-60 (FR-60, 64, 72). Folder charter: files plus item T "the test passes" (`test-passed`), all covered by done W-1, audit passing. Requester line "go ahead". Proposal `covers: []`, `checks: [T]`: it registers, its real run starts once, one `real_run` row exists, and with a scripted Audit PASS item T passes and W-1 is still done and unchanged.
- AC-61 (FR-64). As AC-60 with the folder's test failing in code's rerun: T does not pass, whatever the receipt says, and the real run has not started while T fails (FR-65).
- AC-62 (FR-64, 70). As AC-60 with, one at a time, exit 1, `expect` mismatch, NEEDS_REVISION, no finding, a run that did not start, and an unjudged budget stop: T is open, the outcome is not "Done:", and the row names the receipt (for the unjudged stop, the outcome names it). The next audit does not restore it (FR-71).
- AC-63 (FR-61). A running workflow's item is refused with today's reason. A held one keeps its advice. An item in the proposal's own covers is refused.
- AC-64 (FR-60). An item covered by two done workflows registers.
- AC-65 (FR-68). Real-run item checked by W-1 (passed) and W-2 (later): W-2 exits 1, does not match `expect`, or is not judged: the item is open in `_real_run_open`, at the gate and in the outcome. W-1 failed and W-2 passes: the item passes. The same with copied rows in a follow-up. With W-1's receipt failed and W-2 done but not run, `_identity_audit` starts W-2's real run (FR-65).
- AC-66 (FR-69). W-1 checks item 3 and fails it, W-2 checks item 4 and passes: item 3's row is unchanged. The reverse also holds.
- AC-67 (FR-70). A second registration under an id with a receipt does not run again. An answer does not confirm the item.
- AC-68 (FR-66, 67). The judge prompt and the note hold the new sentence for an own-check item and are byte-identical for real-run items.
- AC-69 (FR-71). A real-run item whose receipt failed is never PASS_WITH_WARNING.
- AC-80 (D2; FR-80 to 82). Message-229 shape: `checks: [45]`, `fixes: [F-46]`, F-46 an open extra issue: registered, one item added with F-46's criterion and check real-run, the real run's `checks` is the new number, item 45 unchanged and still decided by its own check.
- AC-81 (D2; FR-80, 81). Message-242 shape: `checks: []`, same fix: registered, same item. After a passing receipt the outcome is "Done:". After a failing one it is not.
- AC-82 (D2; FR-83). No qualifying finding and `checks: []`: refused. A finding that passed with a warning does not qualify. Two that qualify: refused, nothing added.
- AC-83 (D2; FR-81). A proposal that fails the folder, expect, secret or host test adds nothing. A second proposal in the batch adds at most its own one.
- AC-84 (D2; FR-84, 85). With the added item numbered 46 and an earlier done workflow that fixed the extra issue F-46: no builder owns it, it is neither unpaid nor uncovered, and the next extra issue is above 46.
- AC-50 (NFR-1, 2, 3, 6). The call-count, golden, vendor and ownership tests pass, or fail exactly as they do on 0c4b9dfc (see Baseline).

## Test matrix
Tests are edited with the Edit tool only. Made-up names and data only. The old-code result is confirmed by running the new test on 0c4b9dfc; the column below comes from reading the code and from impact.md's replay.

| # | bug | made-up run | expected now | old code | AC |
|---|---|---|---|---|---|
| T1 | 1 | agent_prd, `ids-unique` "Requirements", R1 and R2 | pass | blocked (fails) | 1 |
| T2 | 1 | same, R2 twice; same, no ids | blocked, evidence names R | blocked, evidence names "Requirements1" (the evidence assert fails) | 2 |
| T3 | 1 | `ids-unique` "All numbers" | pass with warning | blocked (fails) | 3 |
| T4 | 1 | the FR-1 table, both columns | malformed warns, valid blocks | malformed blocks (fails), valid blocks (guard) | 4 |
| T5 | 1 | wrong file, wrong prefix, facts, "Cross section" | blocked | blocked (guard) | 4, 5 |
| T6 | 1 | "Requirements section"; list of headings | pass | blocked (fails) | 6 |
| T7 | 1 | intake with "All numbers", then again | refused with reason, then work starts | accepted at once (fails) | 7, 8 |
| T8 | 1 | full scripted chain with T1's charter | next stage, no pause | `limit` pause (fails) | 10 |
| T9 | 2 | `charter_drop` answer removes the send | gone everywhere in FR-31 | still listed (fails) | 20 |
| T10 | 2 | `limit` answer, asked again, then "Option 2" | fewer options, none names a stage | options list it (fails) | 21 |
| T11 | 2 | running, unknown, malformed field | unchanged | unchanged (guard) | 22 |
| T12 | 2 | LLD with app; both; HLD and LLD; LLD and send | refuse, remove, refuse, part | nothing removed, no reason said (fails) | 23 |
| T13 | 2 | all later stages removed | run ends after this stage | goes on (fails) | 24 |
| T14 | 2 | bare pick, option text, auto, dollars | nothing removed | nothing removed (guard) | 25 |
| T15 | 2 | drop decision with a stage only | items kept, asked again | items dropped (fails) | 26 |
| T16 | 2 | auto-reuse after a removal | stays out | never removed (fails) | 27 |
| T17 | 2 | two stages to one, next version, follow-up | same prefix | wrong prefix, through `_stage_decision` too (fails) | 28 |
| T18 | 2 | Identity claims a removal, no field | code's list shown | claim stands alone (fails) | 29 |
| T19 | 3 | negated and product sentences, no `sends` | no send, no message | send stage (fails) | 40 |
| T20 | 3 | explicit `sends`, with bad entries | email, Slack, in order | field ignored (fails) | 41 |
| T21 | 3 | revised plan | final value | field ignored (fails) | 42 |
| T22 | 3 | four template paths | FR-56 | words decide (fails where the brief matches) | 43 |
| T23 | 4 D1 | replay of messages 223 to 244: "go ahead", proposal with `checks` naming a done workflow's test item, registration, run, receipt, verdict | registers, one receipt, item passes on both | refused as in message 231 (fails) | 60 |
| T24 | 4 D1 | the test fails in code's rerun | item open, real run not started | refused (fails at registration) | 61 |
| T25 | 4 D1 | exit 1, `expect` mismatch, NEEDS_REVISION, no finding, not started, unjudged budget stop | item open, not "Done:" | refused (fails at registration) | 62 |
| T26 | 4 D1 | running workflow's item, held, own covers | refused as today | refused (guard) | 63 |
| T27 | 4 D1 | two done workflows cover the item | registers | refused (fails) | 64 |
| T28 | 4 D1 | an item no workflow covers, W-1's run passed, W-2's run exits 1 or is not judged; the same and a mismatch in a follow-up's copied rows | open | passes (fails; this is the test that shows the masking); a mismatch in the same process is a guard | 65 |
| T29 | 4 D1 | W-1 failed, W-2 passes, started by `_identity_audit` | runs and passes | not started (fails); when called directly it passes (guard, D434) | 65 |
| T30 | 4 D1 | two real runs with different items | each writes its own rows | the other run's row is overwritten (fails) | 66 |
| T31 | 4 D1 | same id again; an answer | no second run, not confirmed | as now (guard) | 67 |
| T32 | 4 D1 | prompts for own-check and real-run items | as FR-66, 67 | no sentence (fails for own-check) | 68 |
| T33 | 4 D1 | malformed and real-run items with a failed receipt | never a warning pass | blocked (guard) | 69 |
| T34 | 4 D2 | message-229 shape, fixes the open extra finding | item added, only it is checked | refused (fails) | 80 |
| T35 | 4 D2 | message-242 shape (`checks: []`) | same, then pass or fail by receipt | refused, "checks is empty" (fails) | 81 |
| T36 | 4 D2 | no qualifying finding; passed with a warning; two that qualify | refused, nothing added | refused (guard) | 82 |
| T37 | 4 D2 | bad folder, expect, secret, host | refused, nothing added | refused (guard) | 83 |
| T38 | 4 D2 | F-number equal to the new item's number | no owner, not unpaid or uncovered | item never added (fails) | 84 |

T23 to T38 use the P46 test helpers with made-up folders, a script that writes one file, and a scripted Audit. They never reach a network or a real mailbox. If D2 is struck, T23 is the whole bug 4 regression. T24 to T26 and T33 need T23 to register before they can prove anything on the new code.

The T19 to T22 tests state the planner's reply, including an absent `sends`, and never rely on the default mock (which still uses `detect_deeds`).

Existing tests that state the old rule and need an intended edit: the send tests of tests/engine/legacy/j2_flow_test.py (8826-9005), if they reach a send other than through the offline mock. Changed on purpose: `test_p22_a_done_workflow_that_covers_the_item_cant_be_replaced_and_the_repeat_goes_to_the_requester` (tests/engine/test_engine_patches.py:1394), which pins the refusal this change removes. Its repeat-stop half moves to a running workflow. Kept as they are, including under D2: :1357 to :1384, :1410, :1418 (empty checks with no finding), the repeat-stop tests, :2996 (a replacement decides), and tests/engine/legacy/j2_flow_test.py:5027-5028. Kept as they are: the "menu.html" block and the "no check twice" question.

## Sibling flaws (impact.md)
| flaw | here |
|---|---|
| heading target "X section" or a list | FR-4 c, d |
| `expect: null` on the counting types, unknown named test, bad path shape | FR-1, FR-7, FR-13 |
| an atom's contract in the item's prompt and at record time | FR-12, FR-13 |
| `_auto_reuse_pick` puts a removed stage back | FR-33 |
| file prefix from the number of stages | FR-35 |
| `names_other` and the no-document message | FR-55 |
| facts written with other punctuation | out: FR-10 |
| a heading or a page element named another way ("3. Requirements" against "Requirements") | out: valid but wrong |
| `ids-unique` reads the whole document at the gate | out: a duplicate in another section still blocks (follow-up) |
| `advisory_checks` ignored at the gate; `pass: None` blocks | out: not about the target |
| removal at other pauses (conflict, approval, question, ruling) | out: decided |
| an item covered by two done workflows; an earlier receipt hiding a later failure; a real run writing other items' rows | FR-60, FR-68, FR-69 |
| D2's finding with no item (impact 4b) | FR-80 to FR-86, pending the owner |
| a later builder proposal that covers an item of a registered real run | out: not shown to be harmful |
| two refusals with different keys never stop the cycle | out: D1 and D2 remove the two refusals |
| the templates or Identity writing a real-run item for the live check (impact 4c) | out |
| "0 of 0 required conditions", `record_rejected` limits | out |

## Interactions
- A and D share `_item_check_gate` and `goal.item_checks`: FR-71 limits FR-7, and `real-run` is never malformed (FR-1).
- B and C both change the stage list: FR-31 and FR-33 cover what C builds.
- B and D do not meet: a removed stage has no charter and no real run.
- A, B and C change prompts in one patch set; D changes them only under NFR-3's condition. One golden re-record.

## Vendoring and records
- `j2.py`, `j2_realization.py` and `j2_send.py` change only through numbered `Edit("P<next>", ...)` entries in `scripts/vendor_j2.py`, with one `PATCH_NOTES` row (vendor_j2.py:3882) that says the patch is prompt-changing (D249). `engine/VENDORED.md` is taken from a derivation into an empty folder. `vendor_j2.py` is never run with the checkout as `--dest`: the tree holds direct edits of D458 and others that are not in the script, so a run there deletes the agent_prd, agent_hld and agent_lld files and undoes 7 more (`--check` reports 25 problems on 0c4b9dfc). `j2.py` gets the same edit by hand, as P49 and P51 did. Where a changed line lies in an earlier patch's new text, that earlier Edit is amended (`apply_edits` refuses an edit that splits an earlier one, vendor_j2.py:3937). The patch table test in tests/engine/test_engine_vendor.py is extended. `rehydrate.py` is Sutra's own file. `prototypes/j2` is not touched.
- `docs/DECISIONS.md` gets one `D<next>` entry and `docs/diagram/decisions.json` its entry. It says that D433 (P30) is amended (a malformed target that cannot be repaired no longer blocks), that D246 (P22) is amended (a done workflow's coverage no longer blocks a real run; a waiting or running one still does, and the repeat stop stays), that D436 (P33) and D452 (P46) are amended by FR-64 to FR-69, that D467 is unchanged, and that D249 applies.
- The prompt goldens are re-recorded once, after all four parts are in (or D1 only, if D2 is struck), and the diff shows only the NFR-3 changes. Only scenarios that pass on 0c4b9dfc are re-recorded; `prd` and `design_docs` are red there and stay as recorded (re-recording would pin "Stopped" as the expected end).
- Baseline on 0c4b9dfc, run 2026-11-30: tests/engine/test_engine_patches.py passes. tests/engine/test_engine_vendor.py fails 3 (`test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`). tests/engine/test_engine_prompts.py fails 3 (`[prd]`, `[design_docs]`, `test_recorder_writes_checks_and_refuses_without_a_source`). These are not this change's to fix.
- RELEASES.md (repository root) does not apply: it versions Sutra OS protocols and is outside `sutra-pro/`; earlier patches (P46 to P51) did not touch it. The record is D<next> and PATCH_NOTES.
- Parts A, B, C, D1 and D2 may be separate Edits or patches, so that D2 can be left out. Commits only when the owner says so; no push. No model run. Targeted tests while working; `scripts/gate.sh` when the owner clears it.

## Assumptions
- A-1. "Malformed" covers an unreadable `expect` on the two counting types, because such a check can never pass either. See Q-2.
- A-2. The plan's `serves` and `inputs_from` links are the only data that says what an app made up by the planner needs. They are the planner's and may link more than a person would, so a removal may be refused that could have worked. Needs are not read in any other way.
- A-3. The website's declared `depends_on` (hld, lld) counts as a need, so an LLD cannot be removed while the website stays, although a website run needs no LLD when none was planned.
- A-4. A send in a run template used in part is not possible after this change, even when the brief asks for one, because no agent reads the brief there.
- A-5. `corrected_check` already strips the trailing words "section" and "heading". FR-4 allows that reading only when the result equals a declared section name, so declared data decides. No word is added.
- A-6. Removal holds for the run's current plan. A charter item that names a removed stage keeps its text.
- A-7. The D1 rule means that a real run on an own-check item can fail an item whose test passes. A fix is a new workflow with its own id and real run. D2, if the owner accepts it, avoids this in the message-229 shape.
- A-8. In the evidence run the proposals never reached the secret-file and host tests (impact.md), so they are not shown to register there even with D1 and D2. The tests use a made-up run.
- A-9. New runs only. A paused or ended run is not repaired.
- Not verified: no test or run was executed for the first draft (the architect ran the baseline above and read the plan of the evidence run; no new test exists yet). The old-code column rests on reading and on impact.md's replay.

## Corrections to impact.md
- "`_auto_reuse_pick` keeps only deeds in `self.stages`, fine" is wrong: it rebuilds documents and pages from the template (j2.py:4054-4060) and can put back a removed one. It is a third writer of the list.
- The send keys are `send_email` and `send_slack_message` (j2_send.py:18-19), not `email` and `slack_message`.
- `site_tag` (marked unverified there) is confirmed, and `rehydrate.py:290` has the same fault.
- Reusing `corrected_check` whole at the gate is unsafe for facts (FR-10) and for headings (FR-11), and its None hides a repaired check that failed (FR-5).
- `depends_on` / `needs` alone do not cover the "LLD for the app" example: `pulse_app` declares none.
- The run template path is not always without a planner (FR-56).
- Bug 4, 4b: "`_real_run_once` needs no change" is wrong. It overwrites the rows of other real runs' items (FR-69).
- Bug 4, 4b names no collision between a new item's number and an extra issue's F-number. In the evidence run the new item would be 46 and the finding is F-46; in general they differ (FR-84).
- Bug 4 says the pin at :1418 must change. It need not: empty `checks` with no qualifying finding is still refused.
- Bug 4 does not note that a registered real run takes an item with an own check out of the workable decision while pending, which would hide a failing test (FR-65).
- Bug 4 lists no run stopped before Audit judged it as a way an earlier pass hides a failure. It is one (FR-68).

## Decisions (settled by the owner)
- Q-1, settled: FR-38 as written. Code's true list is shown beside Identity's text.
- Q-2, settled: yes. An unreadable `expect` on `element-count` or `grep-count` is malformed (FR-1, FR-7, FR-13).
- FR-23 stays strict, and the refusal shows its reason (FR-25).

## Open questions (both settled)
- Q-3, settled: yes. D2 is in this change, within FR-80 to FR-83; code adds the item without asking, with the chat line.
- Q-4, settled: yes. A receipt that failed also fails an item whose own test passes (FR-64).

## Change log
- 2026-11-30 (owner): Q-3 yes, Q-4 yes. Cuts accepted: FR-6, FR-32's rebuild, FR-86 merged into FR-80. FR-26, FR-34, FR-54 to FR-57, FR-62 and FR-72 are acceptance criteria only (no code of their own). The change-request half of FR-20 and FR-21 stays. AC-1, AC-21, T1, T10 follow.
- 2026-11-30: first draft.
- 2026-11-30 solution-architect: Status Refined. FR-1 (`expect` read with the runner's own `as_int`), FR-3 (a raising check never stops the run), FR-36 (a change request has no decision), FR-65 and FR-71 (pending redefined: without it a replacement's real run never starts), FR-69 (unjudged stop writes no row), FR-85 (R1 part clarified), AC-50, AC-62, AC-65, T28, T29 (old-code column corrected), vendoring rules, baseline failures and RELEASES.md added. No requirement removed; proposed cuts are in architecture.md.
- 2026-11-30: Q-1, Q-2 and FR-23 settled. Bug 4 added: D1 (FR-60 to FR-72, required) and D2 (FR-80 to FR-86, pending the owner). NFR-1, NFR-3, non-goals, matrix, siblings and records updated.
