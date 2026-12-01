# Impact: run-blockers
Branch fix/run-blockers at 0c4b9dfc. Evidence run (read only): `~/.sutra-pro-beta/departments/pulse-main-prompt1/runs/j2-20261130-130553-3649`.
Paths are relative to `sutra-pro/`; `j2.py` is `sutra_app/engine/j2.py`. Line numbers are HEAD's.

## Where the code lives
| thing | fact |
|---|---|
| engine | `sutra_app/engine/j2.py`, `j2_send.py`, `j2_realization.py`. DERIVED: `scripts/vendor_j2.py` re-derives them from the pinned `prototypes/j2` extraction plus numbered exact-text `Edit("P<n>", ...)`. Change = an Edit in vendor_j2.py + a `PATCH_NOTES` row (vendor_j2.py:3882) + regenerated `VENDORED.md` + the vendored file; `tests/engine/test_engine_vendor.py` pins all four (and its P1..P51 table test is renamed/extended per patch). `prototypes/j2/**` has the same code, is frozen (D249) and is outside `sutra-pro/`: do not edit |
| run's engine vs HEAD | Installed beta build-info.json `build: eec356b` (20 commits behind HEAD; assumed to be the build the run used, no commit is stored in the run). Compared function by function: `_item_checks_from`, `_item_check_types`, `_item_check_gate`, `_run_item_check`, `_stamp_check`, `corrected_check`, `doc_check`, `_plan_stages`, `_deed_stage`, `_identity_intake` are byte-identical; `j2_send.py` identical; `_stage_decision`, `_identity_hears_requester`, `_identity_limit` differ only by later patches, none about these bugs. All three bugs are present on HEAD (code reading + replay of the pure functions; no run was started) |
| prompt-changing | D249: say so in VENDORED.md, re-record the prompt goldens on purpose (`scripts/record_engine_golden.py --engine --out-dir tests/engine/golden`) |

---

## Bug 1: a wrong target on a recorded check blocks text that passes
### Evidence
| where | what |
|---|---|
| calls.jsonl row 1 (identity) prompt | the only text about the field: `"item_checks": [{"type": one of ["facts-present", "heading-present", "ids-unique", "real-run", "section-not-empty"], "target": str\|[str]\|null, "expect": any\|null}]`. Nothing says what a target means for a type |
| calls.jsonl rows 1 and 2, reply `item_checks` | both times `{"type": "ids-unique", "target": "Requirements", "expect": null}`. The other heading checks use section names as target (51 of 61 are section-not-empty), so the model followed that pattern |
| stage-agent_prd.json `goal.item_checks["Requirements section lists testable requirements with unique IDs"]` | same value, recorded |
| audits.json [0] and [1], F-8 | `BLOCKED_BY_EVIDENCE`: "Code ran this item's check (ids-unique): no Requirements1, Requirements2, ... ids in the document." |
| trace.jsonl seq 82, 150, 153 | gate note in cycle 1 and 2; then "The same failure came back twice in a row" -> pause `limit` |
| chat.jsonl 40, 44, 57, 63 | Identity asked "Set item 8's recorded check to target "R", through the validator if needed"; Coordination: "outside all four workflows"; Audit: "only re-recording that target as "R" clears it". No agent can |
| replay | on agent_prd.md `doc_check(ids-unique, "Requirements")` fails, `"R"` passes ("45 unique id(s)"); `corrected_check(...)` returns None; `check_problems` (the atom rule) already rejects it: `ids-unique targets 'Requirements': only an id prefix such as "R"` |

### Causal path
1. `_identity_intake` j2.py:6559, format string :6648 asks for item_checks with no target rule.
2. `_item_checks_from` :11213 (only caller :6770) keeps any row whose `type` is allowed. `target` and `expect` are never looked at.
3. `_stamp_check` :6841 only tests that each item has a row (D433: "structural only").
4. `_item_check_gate` :11377 (only caller `_turn_audit`, after `_audit_findings`) runs `_run_item_check` :11350 -> `run_check` :1489 -> `doc_check` :1791 ids-unique -> `md_ids` :1614 looks for "Requirements1". `res["pass"] is not True` -> BLOCKED_BY_EVIDENCE.
5. `goal.item_checks` is written only at intake (:6770, and code charters: `stage_goal` :3139, folder goal :6075). No post-intake path re-records it: a wrong target is permanent for the stage.
6. `_identity_audit` :7600, `failure_signature` equal twice -> `_identity_limit` :7389.

### Root cause (confidence high)
An atom's check has a target contract (`check_problems` :1350, rule :1381; told to Adaptation in `templates/*/atom_rules.md`) and a repair (`corrected_check` :1765, used at :8955 and :13154). An ITEM's check (D433) has none of the three: no contract in the prompt, no check when recorded, no repair at the gate. It is not that "the section was written differently": the check never could pass on any document.

### Siblings with the same flaw
- section-not-empty/heading-present target "X section" or a list: gate does not call `corrected_check`, atoms do.
- facts-present written with other spacing/case: same.
- page forms: `element-count` / `grep-count` with `expect: null` -> compared with -1, always fails (:1489 on); named-test with an unknown name; test-passed with a wrong path; file-exists. Here 61 of 61 items had `expect: null` (harmless for document types only).
- ids-unique in the gate reads the WHOLE document; the atom path reads only owned sections (:13093, from run 20261111-191311). A table citing ids elsewhere is a false duplicate.
- `advisory_checks` (types.json:29; :13081) make ids-unique a warning for folder forms at atom level; the gate ignores that.
- gate blocks on `pass: None` ("did not run") exactly as on False.
- `_audit_findings` PASS-without-evidence and `_audit_rubric` blocks are about Audit's own fields, not labels: leave.

### Pinned by
D433 (DECISIONS.md:3052, P30): "turns a PASS whose check did not pass, did not run or does not exist into BLOCKED_BY_EVIDENCE". Tests in tests/engine/test_engine_patches.py: `test_p30_intake_stores_a_check_per_item_by_text` :2465ff, `test_p30_a_charter_with_an_item_without_an_allowed_check_is_refused` :~2500, `test_p30_audit_pass_without_a_passing_check_is_blocked_by_evidence` :~2572 (a wrong file name "menu.html" must stay blocked: keep it), `test_p30_inside_folder...` :2632; tests/engine/test_engine_host.py:456-483 (charter with no checks twice -> asks); tests/library/test_lib_goal.py:279 (record shape); j2_flow_test.py:3637 (atom rule), :3648-3663 (doc_check). Prompt goldens if the format string changes.

### Candidate fixes
**1a (smallest, root; recommended). One repair at the gate, reusing `corrected_check`.** Extend `corrected_check` (3 users after this) with ids-unique: when the target is not an id prefix (`[A-Z]{1,3}`), read it as a section heading of the output type and take the prefix the type's own template declares for that section (`j2_types.template(kind)` `ids_sequential` rule: agent_prd Requirements -> R; Goals G, Actions and authority A, Must never do N, Failure behaviour F, Evaluation V). Data, no word matching. In `_item_check_gate`, for a failing check try the repair, re-run, and when it passes keep Audit's PASS, store the corrected check in `goal.item_checks`, save goal.json, log an event. Caveat: `corrected_check` has no `kind` argument today, and existing heading stripping uses the word "section" (existing behaviour, not new). prd/hld/lld declare prefixes too (`id_prefixes('prd')` = G, R).
**1b (with 1a). Never record an impossible target.** Put the target meaning per type in the :6648 format (as atom_rules.md does) and drop a row in `_item_checks_from` that `check_problems` refuses on shape (type, target, expect), so the stamp's existing re-ask gives Identity the reason. Risks: prompt-changing (goldens); do not use `check_problems` whole (its facts-present rule is a GUESS against the source; its section-not-empty rule refuses `expect: null`, which 51 items of this run have and `doc_check` accepts): only the ids-unique prefix, named-test name and non-empty target parts. After two refusals the existing path asks the Requester "How can each of these be checked?" (:6820), a new pause for a label; so at the second refusal prefer a repair (1a) over the question.
**1c. The stated rule in general (decide: open question 1).** For a check whose target cannot decide anything (not a prefix, no such heading/element kind, unresolved after 1a), the gate leaves Audit's PASS and records "check could not run: target ..." as a warning. Amends D433 ("did not run" blocks). Risk: weakens done-means-built if "unusable" is wide. Keep it to shape faults; a wrong-but-valid target (menu.html) stays blocked. Alternative without weakening: Audit returns a corrected `{item, target}`, code accepts it only if shape-valid and it passes (agent reads, code proves); prompt-changing.

### Test that fails on old code
`make_run()` with `_apply_output("agent_prd")`, `run.goal = {"done_when":[T], "charter_items":[T], "item_checks":{T:{"type":"ids-unique","target":"Requirements","expect":None}}}`, document with `## Requirements` and `1. **R1** ...`, `2. **R2** ...`; `rows = passing_rows([T]); run._item_check_gate(rows, doc, {})` -> assert PASS, stored target "R". Guards: a duplicate R2 stays blocked; no ids stays blocked; a wrong file name stays blocked; sibling "Requirements section" for section-not-empty. Intake: use helper `intake()` (:2449) with a charter holding the bad target. Full flow: a scripted chain like `blocked_prd` whose Identity returns that check; assert no `limit` pause.

---

## Bug 2: a removed stage stays in the plan
### Evidence
| where | what |
|---|---|
| live.json | `"stages": ["agent_prd","agent_hld","agent_lld","send_slack_message","pulse_app"]`, `stage_i` 1, after the answer |
| inbox.jsonl n=1 = chat.jsonl 7 | 'Remove the "test Slack message of the last document" stage: no Slack message of any kind is sent in this run' (answer to a `charter_drop` pause: Keep / Drop) |
| chat 8, 9 | Identity: "The test Slack message stage is removed"; to Adaptation: "Remove the test Slack message stage wherever it appears". Nothing changed. Item 60 of the charter says no Slack message (text only) |
| chat 64 | question text written by Identity: "The remaining steps still list the test Slack message you asked to remove; your answer ... still stands, whichever option you choose"; options 3 and 4 (code's) both list "the test Slack message" |
| inbox n=2 = chat 66 | "Option 3" |
| chat 67 (code), calls.jsonl row 28 (Identity) | code: "go on with ... the test Slack message ..."; Identity's own unsent reply: "will not be sent even though it is still listed" |

### Correction to the report
The user asked for removal ONCE in words (13:21). The second answer was "Option 3", whose own text listed the send. Identity's question told them their answer stood whichever they picked, so the confusion is the engine's. The send would also not have delivered: settings.json `send_mode: dry-run`, `test_slack_target: ""`, Slack is never live (j2_send.py:202). It would, though, be refused ("J2_TEST_SLACK_TARGET is not set", allowed() :149), fail its check and turn the run into "Done with open items" (`_deeds_finished` :6547ff; legacy test asserts exactly that for an unset target). Here pulse_app follows, so `deed_log` is only read if the send is the last stage (unverified for a following page stage).

### Causal path
1. `self.stages` is set once in `_plan_stages` :5647 (:5678), guarded by `if self.stages ... return`; every later call (:4895 from :4966, :5500, :5505) is a no-op.
2. A paused answer resumes in `_run` (j2.py ~:5476-5500) -> `_handoff(p["to"], answer=...)`.
3. `charter_drop` -> `_identity_intake` :6559 with `drop`: the answer goes only into prompt feedback ("list in dropped_from_brief only what they agreed to drop"). Reply format has no field for a stage. `goal`'s fields are charter only.
4. Later answers: `_identity_hears_requester` :7049: `DECISION_FMT` :2372 `drop_items` = done-when numbers; no stage field. A bare pick (`ONLY_PICK`) is read by number only.
5. Options and notes are built from `self.stages[...]`: `_identity_limit` :7424 (`later`, ship and stop options), :7187-7198, `_stage_gate` :5828, `_stage_decision`, `_plan_stages` announcement; also views.py:133 (live.json), summary.json :13822, `_auto_reuse_pick` :4055 (re-adds deeds it finds), rehydrate.py:366.
6. Only two writers ever shorten the list: `_stage_decision` drop :5959-5961, reachable only from the not-enough-money question `_stage_gate` (callers `_advance` :5817, `_turn_adaptation` :8012). `_begin_stage`/`_deed_stage` never look at the charter.

### Root cause (confidence high)
The plan of stages is code state, and no reply format lets the agent that reads the Requester's words change it. Identity promised a removal it has no way to make. The only drop path exists for budget. Secondary: prose ("removed") is not backed by any field, so nothing contradicts it.

### Siblings
Any stage (agent_lld, pulse_app), any pause whose answer is free text: info, charter_drop, limit, fact, question (goes straight to `resume["to"]`, may be Adaptation), conflict, approval, ruling_budget, and a follow-up change (`user_says` :5317; `J2_FIXES`). Adding a stage by answer has the same hole (out of scope). Answers to dollar questions are code-read (D467): must not become a model read. While running, messages wait in the inbox (P4), so all answers pass `_run`.

### Pinned by
D422/D433/D467 text about stage question; tests: `test_p30_finishing_as_it_is_at_the_stage_gate...` (test_engine_patches.py:3567), `test_p30_every_chain_ending...`, tests/engine/test_run_budget.py:515-629, legacy `stage_question` / "Option 2 leave the email out" (j2_flow_test.py ~:8978), tests/engine/test_engine_rehydrate_chain.py:374. Prompt goldens for `DECISION_FMT` / intake format. Records: deliverables.json and goal.json models (library/goal.py is closed: a new charter key needs a model change; a reply-level field does not).

### Candidate fixes
**2a (recommended).** Extract `:5959-5961` into one `_drop_stages(keys)` (only stages after the running one; updates `stages`, `docset`; posts "Left out on the Requester's decision"; saves; records on `decisions[-1]["left_out"]`); `_stage_decision` calls it. Add one shared reply field (e.g. `"drop_stages": [str]` keys, with the remaining stages shown in the prompt) to the two formats where Identity hears a Requester answer: `_identity_intake` (when there is an answer or a change) and `_identity_hears_requester` (with or without limit). Apply before the decision branch so :7193 (the "go on with" line) and `_next_stage` speak from the new list; ignore any key that is not a later stage, and for a click (`ONLY_PICK`) take none.
**2b (wider, one choke point).** One small Identity read in `_run` at the resume (all pauses): only for a typed, non-pick, non-dollar answer and only when later stages exist. Catches conflict/approval/question too; costs one call per typed answer. Choose if the two-format coverage is judged too thin.
Risks: dropping a document another later stage is written from (types' `depends_on` / `needs`; today's drop does not check it; refuse/ask?); `site_tag` and :11870 use `len(self.stages) > 1`, so dropping to one stage after start can change a file prefix (same hazard exists today at the stage gate): unverified; `_auto_reuse_pick` :4055 keeps only deeds in `self.stages`, fine; rehydrate takes stages from summary.json; a model that drops something not asked: list shown in the chat line, reversible only by new run.

### Test
Scripted Identity (as in `blocked_prd`/`intake` helpers): chain brief `CAMPUS_DOCS` + send, pause `charter_drop` (reply with `dropped_from_brief`), answer text "Keep them. Remove the test email stage." with mocked reply `drop_stages:["send_email"]`; assert `send_email` not in `run.stages`, not in any later `_identity_limit` option, `deed_log` empty, no deed receipt, live view stages updated. Second: the same during a `limit` pause (answer text, then "Option 3"). Third: key of the running or an unknown stage is ignored. Old code: key ignored, stages unchanged -> fails.

---

## Bug 3: the send rule fires on a mention (and on a prohibition)
### Evidence
| run | matched text (replay of `j2_send._SEND_SLACK` on task.json user_text) | result |
|---|---|---|
| evidence run | only `send Slack`, inside "**Don't send Slack messages** or emails ... while we review" | stage `send_slack_message` added after agent_lld (chat 4: "then test Slack message of the last document"). The "Slack digest" mentions match NOTHING |
| pulse-slack/j2-20261130-052225-e63d | `Send me one Slack` (what the agent to be built must do) | chat 4: "A send needs a document to send ... nothing will be sent."; no stages |
| mailtoslack/j2-20261127-152330-6bc7 | `Send: one Slack`, `message to me only, finding my Slack` | same warning |

Replay: `detect_deeds("Don't send Slack messages or emails while we review.")` -> `['send_slack_message']`; `"Never email me anything"` -> `['send_email']`; `"Pulse prepares a short private daily Slack digest"` -> `[]`.

### Corrections to the report
1. The message "A send needs a document to send..." is NOT in this run (0 hits in chat, events, calls, trace). It is from pulse-slack 052225 and mailtoslack 152330, where `docs` was empty. Here docs existed, so the stage was added silently.
2. The document chain was not added by the send rule: Adaptation's planner chose agent_prd, agent_hld, agent_lld, pulse_app (deliverables.json `deliverables`; chat 3 gives its reasons). No send appears in its list. If a chain is unwanted, that is a planner question, not this bug.
3. Cause is not "the brief mentions a Slack digest": it is the negated sentence, and (other runs) the built agent's own behaviour. Word matching cannot tell either from a request to send a document.
4. The false message also reached agents: pulse-slack chat 6, Identity: "System said a send needs a document and nothing will be sent".

### Causal path
`_run`/`_plan_or_stop` :4893 -> `_plan_stages` :5661 `j2_send.detect_deeds(*said)` (j2_send.py:40, regexes :31-33; only caller besides tests) -> :5662-5667 `names_other` warning -> :5668-5671 no-document warning -> :5678 `stages = docs + deeds + site` -> `_begin_stage` :5989 -> `_deed_stage` :6078. `said` = request + intake answers.
Inventory: docs/reference/j2/docs/hardcoding-inventory.md:359 and :771, both KEYWORD, owner "Adaptation (planner)", decision, phase C. Sibling keyword rules: `asks_updates` (j2_send.py:49) is now only the mock's (Identity's `email_updates` field replaced it, :6639, good precedent); `names_other` :170 reads addresses/# or @ tokens out of the brief (a warning only); `_identity_send_confirm` :6140 regex yes (code-read answer, leave); `parse_decision`, mocks only.

### Root cause (confidence high)
A send stage is decided by verb-near-noun regexes over the whole brief, not by an agent reading it. The stage's meaning (a TEST send of the last finished document) is never in the brief's terms.

### Candidate fixes
**3a (recommended).** Move the choice to Adaptation's planner, which already reads brief + answers: add `"sends": [...]` to `DELIVERABLES_FMT` (j2_realization.py:558) and one plain rule in `types_text` :638 (a send is listed only when the Requester asks that a finished document of this run be sent to them by email/Slack; what the built product does, and any sentence forbidding a send, is not one). `_deliverables` returns it; `_plan_stages` uses it filtered to `email`/`slack_message` keys (never `milestone_email`); absent/unknown -> none (fail closed). Keep `detect_deeds` for the mock planner only (`deliverable_mocks` :1191, `offline` in `_deliverables` :5697), as `asks_updates` is, so legacy send tests keep working offline.
Other callers to cover: `_run_tpl_start` path (run templates, no planner; decide `sends=[]`), `single` outputs (return before), a revise round (`revise_task` uses the same format so the field must survive `plan`'s parse/revise). `names_other` and the no-document warning: with a reading agent, sends with no document is the planner contradicting itself: drop the message or return it as a plan fault (`deliverable_faults` :301).
**3b (smaller, weaker).** Delete send deeds from plan (documents never auto-send). Needs owner's word: removes a tested feature.
Not a fix: negation words in the regex (a keyword rule).
Risks: prompt-changing (goldens `prompts_*.json`, api shapes untouched), planner may over-ask (judge T1 question is about deliverables only); deliverables.json is stored as an open object (library/records.py:427), so `sends` in plan passes.

### Pinned by
tests/engine/legacy/j2_flow_test.py `send_deeds` :8826-9005 (`detect_deeds` unit asserts :8856ff; `run.stages` with send; "A send needs a document" :8987; needs SUTRA_SLOW=1); :9232-9247 (`plan_fmt`, `R.plan_fmt()` unchanged without types); test_engine_patches.py:474, :3546, :5281; test_run_budget.py:605-629; docs/design/engine.md:32,:484; atom-schema.md "Send deeds"; j2-handoff.md:84 (reference copies, not edited).

### Test
Mock planner returning `sends` absent with a brief containing "Don't send Slack messages or emails" (and "agent sends me a Slack digest") on a doc chain -> no send stage (old code adds it) and no "A send needs a document" line on a non-document brief. Positive: planner `sends:["send_email"]` -> stage kept in order docs, sends, pages. Offline mock must NOT use `detect_deeds` on the negative brief unless the test sets `mock_deliverables`; therefore drive the test with a captured planner reply (`mock_deliverables` + an explicit `sends`), not the default mock.

---

## Bug 4: the authorised real run is refused because a finished workflow covers its item
### Evidence (run re-read at live.json `at` 2026-11-30T15:17:21Z: stage pulse_app, cycle 9, v11, still going)
| where | what |
|---|---|
| goal.json `done_when` | 45 items: 44 "<file> is in the folder" and item 45 "The test tests/run_all.py passes when code runs it". Item 45's check: `{"type":"test-passed","target":"tests/run_all.py"}`. **No item has check `real-run`**, and none is about reading a mailbox |
| workflows.json W-28 | `status: done`, `covers [39..45]`, `real_run` null, builder status of item 45 `built` |
| audits.json (v9) | item 45 PASS: "python3 tests/run_all.py exited 0 in code's own rerun ... 85 passed, 0 failed, 5 blocked". F-46 is an EXTRA issue (BLOCKED_BY_EVIDENCE, "R29, R42, R43: access verified per mailbox, real threads previewed"), so code says "Workable: yes" (chat 220, 239) |
| inbox n=5 = chat 223 | the user: folder exists and is empty, "Go ahead with the real read-only check of the five mailboxes and the proposed digest." |
| goal.json `confirmed_facts` | Identity filed that authorisation as a confirmed fact of item 45 (chat 226), the wrong item: there was no right one |
| chat 229 proposal 2 | `covers: []`, `fixes: [F-46, F-48]`, `real_run`: command `python3 run.py check present --local-proxy`, folder the output folder, **`checks: [45]`**, `expect`, two `secret_files`, three `hosts` |
| chat 231, trace.jsonl seq 669 | refused with the quoted text; W-31 of the same batch registered (232) |
| chat 240-244 | Identity: "Claim no done-when item for the run"; Adaptation sent `checks: []`; refused again: "real_run checks is empty: a real run decides the done-when item(s) only running it on the Requester's files can meet, so name them there" (seq 703) |
| receipts.jsonl | 413 rows, no `real_run` row: it never ran |

### Who refused
Code, not a model: `_register` j2.py:9902 -> `_cover_conflict` :10147 (text :10163-10166) for 231, and the empty-checks test at :10061 for 244. The word "Validator" is code's speaker name.

### Causal path
1. Stage charter: `_begin_stage` :5989 -> `_folder_stage_goal` :6035 writes items only from the documents' file list and test (:6062-6065). No agent writes it, and the brief's "verify access for each mailbox, show real threads" (PRD R29, R42, R43) becomes no item. The PRD field "Checked by" holds only code/test_run/rubric (45 requirements: 15/29/1), so nothing marks a requirement as needing a real run.
2. `item_checks` there is code's `file-exists`/`test-passed` (:6063-6065), never `real-run`. (Where Identity writes a folder charter, :6648 tells it about `real-run`.)
3. Planning: every item is covered by a builder workflow (a `test-passed` item must be), and `_register` builds `cover_now` (:9926) from workflows in running/done and waiting ones not replaced; `planned = cover_now | batch covers` (:9933).
4. `real_run.checks` (:10056-10070): must be a non-empty list of done-when numbers, and none may be in `planned`. An item some done workflow covers -> `_cover_conflict`; done can't be superseded (`_supersede` :10185 takes registered/held only). So after the build ends, EVERY item is covered, and a real run proposed then can never register; `checks: []` is also refused. There is no shape that registers: a dead end, both ways.
5. Other tests: `real_run_problems` (folder, command) and `real_run_expect_problems` run before the `checks` test, so both passed for 231 and 244. `real_run_env_problems` (secret files) and the hosts test come after it and were not reached: unverified.

How a receipt reaches an item today: registered `real_run.checks` -> `_real_run_items` :6152 (pending items leave `workable` via `audit.after_real_run`, :13329) -> when the rest is workable, `_real_run_next` :6294 (from `_goal_done` :7359 and `_identity_audit` :7621) runs each done workflow's real run once per id -> `_real_run_once` :6308: exit 0, `expect` diff, then `_judge_real_run` :6424 (one Audit call, P33) -> `real_runs_done[wid]`, `real_run_item_ok[text]`, and the latest audit's row is overwritten (PASS, NEEDS_REVISION or FAIL). `_real_run_open` :6267 and `_real_run_pending` :6177 block "Done:"; `_run_item_check` :11350 reads the receipt only for items of type `real-run`. A receipt row is in receipts.jsonl (D464 adds its record).

### Root cause (confidence: high on the refusals; moderate-high on which fix is right)
Two layers. (a) Coverage by a finished builder is treated as ownership of the verdict: D246 (P22) chose "done can't be superseded, so it can't be met in this run". (b) The deeper one: in an application stage after documents, the charter holds no item a real run could legitimately decide, so Adaptation had to borrow item 45 or name none; both are refused.

### Corrections to the hypothesis
1. True as to mechanism: a done workflow's coverage blocks the real run. But **item 45 is the test suite, not the mailbox check**. Satisfying it with the receipt is not what the run needs: item 45 already passes by code's own rerun. If the literal change were made, `_real_run_once` would replace its PASS with Audit's judgement of `check present` output on "tests/run_all.py passes", which that output does not show, so item 45 would likely turn NEEDS_REVISION (or FAIL on a non-zero exit) and the live check would still have no item of its own.
2. Msgs 229-233 are only half of it; 244 refuses the same run with empty checks. Fixing 231 alone leaves 244.
3. "Requester authorisation" is not a gate in code: D452 (P46) runs a planned real run unasked. What code checks is the folder named by the Requester and existing, secret files named, hosts listed, the command starting with the form's runner.
4. The real run is not required for "Done": F-46 is an extra issue that `workable()` never reads, so only Identity's refusal to declare done kept this run from ending without it.

### HEAD
`_register`, `_cover_conflict`, `_real_run_items`, `_real_run_open`, `_folder_stage_goal`, `_supersede`, `real_run_problems` are byte-identical to the installed eec356b (`_real_run_once`, `_real_run_next`, `_judge_real_run` differ only by P49/P51). HEAD reproduces it.

### Safety limits that must survive
- A failed receipt never passes an item: `exit != 0`, an `expect` mismatch, no finding or NEEDS_REVISION, budget refused before Audit (`real_run_unjudged`, P51) all leave it open.
- An earlier pass must not mask a failing receipt. **It can today**: `_real_run_open`'s `passed` and `_run_item_check` take `any(...)` over workflows, and a later run that exits non-zero makes no `judged` entry, so `real_run_item_ok[t]` keeps the older True and the older workflow still "passed". (The latest audit row is set to FAIL at that moment, but the next audit writes a new row; code reading, not replayed.) With coverage loosened this becomes easier to reach: the LATEST row for an item must decide.
- The item's own check (test-passed, file-exists) keeps being run by `_item_check_gate`; the receipt is an extra condition, never a substitute for it.
- Each workflow's real run at most once (`_ran_real_run`, also across follow-ups); folder/secret/host/expect rules; never a run the brief does not ask for (real_run.md); P43: an answer never confirms a real-run item; hard budget (D467) before the command's Audit call and every process.
- Read-only is enforced only by srt's write folder, the hosts list and the script; no code proves "read-only mailbox". Unchanged by any fix.

### Siblings
- the same refusal for `checks` naming an item of a `running` workflow; waiting ones have advice (replaces).
- an item covered by two done workflows: `_cover_conflict` names only the first; both would lock.
- the refusal (`real_run_checks`, (45,)) vs (`real_run_checks`, ()) are different keys, so `_repeat_stop` never fires: no Requester question, just a silent lost run.
- later cycles: coverage never expires; a "fix" workflow with `covers: []` (like W-31, W-32) is the only way on, and it has no item.
- the clash direction (:9929): a batch proposal without real_run that covers an item a real run in the batch checks is refused; but a REGISTERED real run's item and a later builder proposal covering it is not refused here (`rr_by` is per batch): unverified as harmful.
- `_real_run_once` would overwrite a passing non-real-run row, as above; `_real_run_answer`/`_judge_real_run` read only `checks`.
- follow-ups (D429) after a run that ended: the same lock, all items are covered by the parent's done workflows (if rehydrated; unverified).
- website/document outputs have no `test_runner`, so no real run.

### Pinned by
D246 (P22) text above, D434, D436 (P33), D452 (P46), D448 (P43), D463/D464/D466 (folder, record, argument paths: untouched). tests/engine/test_engine_patches.py: `test_p22_a_done_workflow_that_covers_the_item_cant_be_replaced_and_the_repeat_goes_to_the_requester` :1394 (pins exactly this), :1357, :1369, :1384, :1410, :1418-1420 (empty checks), :1427-1494 (repeat stop), :2398 (every rejection sets its key, checked from source), `test_p46_*` :2708-3057 and `test_p46_a_replacements_real_run_decides_the_item_the_failed_one_checked` :2996, `test_p33_*` :3068-3170, :3130 (real-run item), :2500; tests/engine/legacy/j2_flow_test.py:5027-5028; tests/engine/test_agent_docs.py:282 (the folder charter's items and checks). DECISIONS D246 is a decision this overrides.

### Candidate fixes
**4a (what the user asked; smallest).** A `done` workflow does not lock an item: drop `"done"` from `cover_now` (:9926) for items a real run in the batch checks, and from `_cover_conflict` (keep `running`). Then in `_real_run_once` an item whose own recorded check is not `real-run` passes only if that row already passed AND the receipt passed; a failed receipt fails it; latest row decides (fix the `any()` above); `_item_check_gate` also blocks a passed item whose latest receipt failed. Amends D246. Correct for a true real-run item covered by mistake (the 0c75 case) and gives what was asked; but for THIS run it makes the test item hang on the live check (correction 1).
**4b (recommended together with 4a; unblocks this run correctly).** Give the real run its own item instead of borrowing one. When a proposal carries a `real_run` with `checks: []` (or only already covered code-checked items) and `fixes` an open finding of the latest audit that has no done-when item (F-46), code adds that finding's criterion as a done-when item with check `{"type":"real-run"}` (text from Audit's field, appended to `done_when`, `charter_items`, `item_checks`, recorded and shown) and puts its number in `checks`. Its receipt then decides it by the existing path (P33 Audit reading, `_real_run_open`), "Done:" cannot skip it, `_real_run_once` needs no change to the test item. No keyword rule: it keys on fields (real_run present, finding id with no item, latest audit). Risks: an agent-raised extra item widens the charter (bound it: only one per proposal, only findings Audit filed as not passed, only when the Requester named the folder and real_run passes `real_run_problems`); `_flag_unpaid` (:13577) when rate cards are on: give the item a price or exempt real-run items; `_next_stage`/`_open_items` read done_when and must see the status (`by_run` already skips it); a refused later finding id.
**4c (deeper, prompt/template-changing, larger).** The folder charter carries a real-run item from the start: the agent PRD's "Checked by" gains `real_run` and `_folder_stage_goal` adds those requirements as items with a `real-run` check; or Identity writes the folder charter. Best long-term answer (brief's required behaviour is an item, D433), not smallest.
Recommended order: 4b, then 4a with the latest-receipt rule. 4b alone fixes this run; 4a alone does not.

### Test that fails on old code
Helpers of the P46 block (`p31` fixture, `say`, `_register`), tmp folder named in the brief, a script that writes a file, srt off as in `test_p46_with_the_sandbox_switch_off...`:
1. Charter of a folder stage (`_folder_stage_goal` shape): items = files + `test-passed`; W-1 done covers all. Requester line: "created, go ahead". Audit with an extra BLOCKED finding F-n. `_register` a proposal `fixes:[F-n]`, `real_run` with `checks: []` -> old: refused "checks is empty"; new: registered, done_when gains the finding's text with check real-run.
2. `_goal_done` -> real run starts once; scripted Audit PASS -> item passes, outcome "Done:"; the test-passed item still passes by its own check.
3. Same with `checks: [45]` covered by done W-1 (4a): registers; receipt passes -> both own check and receipt; receipt exit 1 -> item fails and the outcome is "Done with open items", although the earlier audit passed it.
4. Earlier real run passed, later one exits 1: item open (fails today).
5. `expect` mismatch, NEEDS_REVISION, unjudged budget stop: item open. Running workflow's item: still refused. Two done workflows covering the item: registers. Second proposal with the same id: no rerun.
6. Full flow replay of the sequence: Identity pause "fact" -> answer -> Adaptation -> Priority -> `_register` -> `_real_run_once`; assert one `real_run` row.
Update :1394 and :1418 (the pins) on purpose, plus test_p22 :2398 key list if a key is added.

### Interactions with bugs 1-3
- Bug 1: same gate (`_item_check_gate`) and same `item_checks` store; 4a's "latest receipt blocks" lands in it, and 1c (pass with a warning when a check can't run) must not apply to `real-run` items. 4b adds an item with a fixed shape, so 1b's validation must accept `real-run` with null target.
- Bug 2: 2a's stage drop is separate, but the send stage did run here: receipts.jsonl W-21 `send_slack_message` refused "J2_TEST_SLACK_TARGET is not set" (19:44, chat 156-157). As pulse_app follows it, `_deeds_finished` is not used. This replaces the "unverified" note above.
- Bug 3: none, other than the send stage being created.
- All four touch `vendor_j2.py`; one prompt re-record. Numbers: each needs its own D/P or one combined; assigned at merge.

### Open questions (bug 4)
1. Should the live check become its own done-when item (4b/4c), or only the literal rule (4a)? Recommended 4b + 4a.
2. May code add a done-when item from an Audit finding during a run, or must the Requester's yes be recorded for it (a short confirmation question)?
3. When a real run checks a code-checked item (tests, files): should the receipt be required, or only informative, for that item?
4. Should the running session be repaired to let the live check happen, or is it over for this ticket?

---

## Interactions
- Fix 3 prevents the stage existing here; fix 2 still needed: any later stage (and a real requested send the user changes their mind about). Fix 2 does not repair fix 3's false warning.
- 1 and 2 meet in `_identity_limit`: bug 1 created the pause, bug 2 polluted its options. Same question text also says "0 of 0 required conditions".
- Both 2a and 3a alter prompt formats and `_plan_stages`/`stages`; share the stage key vocabulary (`stage_words` :5789) and one golden re-record.
- `_auto_reuse_pick` :4055 reads deeds back from `self.stages`: keep after 3a.
- Side observation, not in the three: goal.json `done_when` over 40, conditions.json assumptions over 100 and workflows.json args over 40 are `record_rejected` (run.stderr.log); goal.trigger is "extra". Out of scope.

## Decisions amended and numbers
Amends: D433 (P30, item checks), D467/D422/D431 wording only if options/limit text change, D249 applied (prompts). D454-style "agent reading, not word matching" precedent: D433 "status set by agents, never inferred from words", `email_updates`.
Highest on this branch: D467, P51, E35. Next free: D468, P52, E36. Another change takes D469/P53 and an open ticket may take D468/P52 (unverified), so pick final numbers at merge. Each needs DECISIONS.md `## D<n> — title`, docs/diagram/decisions.json entry, PATCH_NOTES row. No port edit (E) is needed unless the page shows new text.

## Test commands (from sutra-pro/)
| purpose | command |
|---|---|
| target | `scripts/py -m pytest tests/engine/test_engine_patches.py tests/engine/test_engine_vendor.py tests/engine/test_engine_host.py -q` |
| budget/flow | `scripts/py -m pytest tests/engine/test_run_budget.py tests/engine/test_engine_usd_flow.py tests/engine/test_engine_rehydrate_chain.py -q` |
| library | `scripts/py -m pytest tests/library/test_lib_goal.py -q` |
| legacy + goldens | `SUTRA_SLOW=1 scripts/py -m pytest tests/engine -q` (slow) |
| decisions, ownership | `scripts/py -m pytest tests/test_diagram_decisions.py tests/test_ownership.py -q` |
| vendor drift | `scripts/py scripts/vendor_j2.py --source <extraction> --commit <pin> --check` (recipe in VENDORED.md) |
| whole gate, foreground, before push | `scripts/gate.sh` |
None run in this stage.

## Open questions for the owner
1. Item check whose target is unusable and cannot be repaired: keep Audit's PASS with a warning (1c, amends D433), or ask Identity to re-record (a new loop)? Recommended: 1a repair, then re-ask at record time; 1c only for shape faults.
2. Removing a document that a later stage is written from (e.g. the LLD for the app): allow, refuse with a reason, or ask?
3. Which answers may remove a stage: any typed answer (2b) or only Identity's hears (2a)?
4. Should send stages remain a feature at all (3b)? Today they are test sends only, Slack never live, and refused when no test target is set.
5. Did you want the document chain (PRD, HLD, LLD) before the app? The planner chose it, not the send rule.
6. Should a paused run of today (this one, currently in the HLD stage with the send still listed) be repaired, or only new runs?

## Follow-up (not in this ticket)

Planner adds a full PRD/HLD/LLD chain for a build request (~$19 before any code in run j2-20261130-130553-3649); should be proportional and shown on the card so the user can drop it.

Separate follow-up (not this branch): Identity's final message said 'We're finished' without saying the authorised real run never happened, although Audit asked it to tell the Requester plainly (run j2-20261130-130553-3649, msgs 252-255).
