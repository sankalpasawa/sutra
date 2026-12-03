# Impact: untested-not-failing (bug B3)
Written 2026-12-02 at commit ff2ff094 (origin/main, branch `fix/untested-not-failing`). Paths are relative to `sutra-pro/`. `j2.py` means `sutra_app/engine/j2.py`. Nothing was run: reading and grep only.

## Verdict
The bug is still there, unchanged in its main path. D470 (P54) fixed one neighbour only: a check that can never run because of how its target is written. D474 (P57) removed the trigger of the original run (an install for a requirements.txt with no package), not the fault.

The fault in one sentence: `_item_check_gate` treats `pass: None` (did not run) and `pass: False` (ran and failed) the same way, and every reader after it sees one failing row with one label.

## Run evidence (quoted from the earlier analysis of run R3, made at b255deb1)
- receipts.jsonl: `test-passed` pass true for W-8 to W-14; `env_install` exit 1; then W-15 to W-19 `test-passed` with `pass: null`, "the test was not rerun: its packages are not installed yet".
- audits.json v17 and v19: 14 rows BLOCKED_BY_EVIDENCE, notes "Code ran this item's check (test-passed): the test was not rerun ..." with Audit's own passing note kept inside.
- events.jsonl:1881, Identity: "Still not right (17: 16 built but failing, 1 not proposed)".

## 1. Producers of `pass: None` and what the gate does today

Gate logic read at `j2.py:12548-12589`. A row Audit passed is checked (`:12559-12562`). If the result is not `True`, D470 tries `repaired_checks` and sets `malformed = not target_ok(chk)` (`:12563-12573`). The real-run receipt is read only when `malformed` or the result is `True` (`:12576`). A `malformed` row with no failing receipt becomes PASS_WITH_WARNING (`:12581-12583`). Everything else that is not `True` becomes BLOCKED_BY_EVIDENCE, `pass: False`, note "Code ran this item's check (type): evidence" (`:12586-12588`).

| # | producer | file:line | evidence text | gate result today |
|---|---|---|---|---|
| 1 | environment not installed (the R3 case) | `j2.py:1141-1142`, `env_missing` `:764-769` | "the test was not rerun: its packages are not installed yet" (or with pip's problem) | BLOCKED_BY_EVIDENCE, pass False |
| 2 | sandbox on, no sandbox command | `j2.py:1133-1134` | "J2_SANDBOX_CMD is not set, so the test was not rerun" | BLOCKED_BY_EVIDENCE |
| 3 | sandbox or test could not start (OSError) | `j2.py:1164-1166` | "the sandbox could not start: ..." | BLOCKED_BY_EVIDENCE |
| 4 | form names no test runner | `j2.py:12539-12540` | "this output's form names no test runner" | BLOCKED_BY_EVIDENCE |
| 5 | render check not available (no browser) | `j2.py:12534-12535` | "the render check didn't run: ..." | BLOCKED_BY_EVIDENCE |
| 6 | tap-targets without a browser | `j2.py:1736-1737` | "could not run: ..." | BLOCKED_BY_EVIDENCE |
| 7 | behaviour steps without a result | `sutra_app/engine/j2_check.py:481`, `:524` | "could not run: ..." | BLOCKED_BY_EVIDENCE |
| 8 | send receipt not sent / dry run | `sutra_app/engine/j2_send.py:250`, `:264` | "Not sent (dry run)" | BLOCKED_BY_EVIDENCE if a `deed-send` check is ever an item check (unverified) |
| 9 | any exception in the runner | `j2.py:12545-12546` | "the check could not run: <error>" | PASS_WITH_WARNING when the target is malformed and nothing repairs it; else BLOCKED_BY_EVIDENCE |

Not `None` (these stay real failures): a test that ran past its time limit returns `pass: False` (`j2.py:1160-1163`); a test target that is not a file returns `False` (`:1135-1136`); `run_check`'s own `except` returns `False` with "the check couldn't run" (`:1774-1775`); an item with no check returns `False` (`:12562`).

Three more facts:
- The note says "Code ran this item's check" for a check that did not run (`:12587`).
- For a not-run check the latest real-run receipt is never consulted (`:12576`), so a passing receipt does not help the item.
- The builder path already keeps the two apart: `_run_checks` sets the atom to "could not run", "never a failed attempt, never escalated" (`j2.py:14320-14323`). The audit gate is the path that merges them.

Sibling with the same merge: the folder's necessary condition "test-passed" calls `sandbox_rerun` and returns `met = rr["pass"] is True` (`j2.py:14684-14690`). A not-run rerun is an unmet condition, and `blocks(c)` (`:2366-2368`) stops `workable()` unless the condition is a warning. A fix at the gate alone leaves this one.

## 2. Where the row is read and labelled

| step | file:line | what happens to a not-run row today |
|---|---|---|
| audit row | `j2.py:12586-12588` | verdict BLOCKED_BY_EVIDENCE, pass False, note "Code ran this item's check ..." |
| event | `j2.py:12589` | validator `item_check` event with the evidence |
| `all_pass` | `j2.py:14531`, `:6871`, `:8409` | False (any row with pass False) |
| tally line | `_audit_tally` `j2.py:14501-14509` | "N BLOCKED_BY_EVIDENCE (F-..)"; then "Workable (code): no, N problem(s)" (`:14547-14548`) |
| audits.json | `_save_audits` `j2.py:13225` | row saved as is |
| library record | `sutra_app/library/evaluation.py:44-45` (closed `Verdict` list), `:84-100` (closed `Finding` fields), `:65-72` (pass must match the verdict), `sutra_app/library/base.py:64-65` (`extra="forbid"`) | valid today. A new verdict or a new row field is rejected until `evaluation.py` and `tests/library/test_lib_evaluation.py:19` change. `records.py:405` only routes audits.json to this model |
| `workable()` | `j2.py:3638-3639`; copy in `sutra_app/engine/fnodes/registry.py:218-219` | "done-when item n (F-n BLOCKED_BY_EVIDENCE): ..." |
| `failure_signature` | `j2.py:3677-3680`, used at `:8166` | counts it (`criterion|verdict`). Two audits with the same not-run rows read as "the same failure came back twice" (`:8183-8189`) and open the limit question |
| Identity's prompt | `j2.py:8217-8218`, rows from `_findings` `:7544-7551` | gets the row (verdict, note) under AUDIT'S FINDINGS and the workable line. Told "Not workable: it goes back to Adaptation" |
| Adaptation's prompt | `j2.py:8556-8559`, `:8752`; hand-off text `:8260-8262`, `:8415` | the row is in OPEN AUDIT FINDINGS with "Propose the smallest workflows that close the gap". Yes: a fix workflow is asked for as if the check failed. The offline mock proposes "Fix item n" for it (`:8617-8620`) |
| lessons | `_learn` `j2.py:14895-14897` | a not-run row that later passes is told to Adaptation as "AUDIT CONFIRMED THESE FIXES WORKED", so a false lesson can be saved |
| open list | `_identity_limit` `j2.py:7920-7922`, `_open_list` `:8100-8102` | the plain item text, no suffix |
| `_item_status` | `j2.py:7808-7825` | "built but failing" for any item a done workflow covers (`:7817-7818`) |
| rows shown | `_gap_rows` `j2.py:7853-7855`, `shown` `:7967` | "item n name (built but failing)"; `drop` is True, so "Leave out" offers it; `still()` says "still failing" (`:2615-2622`, `:7971`) |
| header | `gap_list` `j2.py:2669-2684`, `gap_kind` `:2625-2630`, `GAP_KINDS` `:2612-2614` | counted as "built but failing", the default for any ending not in `GAP_KINDS` |
| outcome | `_goal_done` `j2.py:7898-7905`, `_ship_outcome` `:4570-4579`, `_chain_done` `:12518-12522` | "Done with open items: ... Still not workable: done-when item n (F-n BLOCKED_BY_EVIDENCE): ..." |
| status word | `j2.py:15040` | `done_with_open_items` |
| report metrics | `_metrics` `j2.py:14948-14951`; `check_summary` `:3656-3674` | counted under `fail`; listed after "Still failing:" |
| function narration | `sutra_app/engine/fnodes/output.py:53-58`, `:253-266` | "is blocked by missing evidence". An unknown verdict falls back to its lower-case words (`:257`, `:265`) |
| page, audit table | `sutra_app/ui/pages/j2_ui.html:509-512`, `:865-871` | no entry for BLOCKED_BY_EVIDENCE in `VERDICT`; shown as "blocked by evidence"; the cell colour follows `r.pass`; an unknown verdict falls back the same way |
| page, findings count | `sutra_app/ui/pages/j2_ui.html:4608` | open finding when `r.pass === false` |
| page, chat | `sutra_app/ui/static/js/chat_view.js:122`, `j2_ui.html:1022` | a last line that does not start with "-", "Still not right", "Some parts" or "I couldn't tell" is taken as the question. A new closing sentence under the list must start with one of these, or both places change |
| finish tone | `sutra_app/ui/static/js/chat_view.js:321` | `done_with_open_items` is "warn" |
| rehydrate | `sutra_app/engine/rehydrate.py:330-334`, `:415` | audits restored as saved; no label mapping. Run state kept only in memory (like `target_warned`, `j2.py:4114`) is not in `RESTORED` (`rehydrate.py:61`) |

No JS file maps the words "built but failing" or BLOCKED_BY_EVIDENCE to a label or colour (grep over `sutra_app/ui/`).

## 3. Existing states that are close, and the candidates

| existing state | where | meaning today | fit for "the check could not run" |
|---|---|---|---|
| "built, not checked yet" / "(not checked yet)" | `GAP_KINDS` `j2.py:2614`, `_open_list` `:8119-8124`, `_item_status` `:7812-7813` | built after the last audit | Close in words. Side effects: the closing sentence "Some parts were built after the last check" (`:2682-2683`) is untrue for this cause, and such a row is never offered for "Leave out" (`:7855`) |
| PASS_WITH_WARNING via `_target_warning` | `j2.py:12591-12602` | the check can never run as written; Audit's pass stands | Makes the row pass. D470 "Rejected" says: "passing every check that did not run (a missing file or browser would pass)" (`docs/DECISIONS.md:3367`) |
| TO_BE_CONFIRMED, UNPAID | `j2.py:14476-14479`, `_flag_unpaid` `:14785` | verdicts set by code, already in the library list | Precedent that code may set a verdict of its own. TO_BE_CONFIRMED itself is tied to the charter's facts (`_tbc_blocked` `:12487-12495`, `only_tbc` `:8180`), so it cannot be reused |
| atom status "could not run" | `j2.py:14320-14323` | a builder's check with `pass: None` | Same idea, on the builder path only |

Every candidate below needs code to know "did not run" as a field, not from the note's words (D433, D470 "Rejected", D473). The fact exists once, as `res["pass"] is None` at `j2.py:12563`, and is lost at `:12586`. How it is carried is a choice of its own:

| carrier | change | cost |
|---|---|---|
| a new verdict on the row | `evaluation.py:44` plus library tests | readers that test `not r["pass"]` keep working; `failure_signature` text changes |
| a new field on the row | `Finding` in `evaluation.py:84-100` plus library tests | every reader must be taught the field |
| split the existing verdicts: ran and failed becomes NEEDS_REVISION (as D470 did for receipts, `j2.py:6866`), not run keeps BLOCKED_BY_EVIDENCE | no library change | BLOCKED_BY_EVIDENCE also means "no finding", "pass without evidence", "no runnable check" and Audit's own choice (`:14470-14475`, `:12562`), so the verdict alone does not mean "not run"; many tests assert BLOCKED_BY_EVIDENCE for a failed check |
| memory on the run only | none in the library | lost at rehydrate; D470 rejected "keeping the verdicts in memory beside the rows" |

Candidates, smallest first. Not chosen here.

| # | candidate | what changes | what it risks | size |
|---|---|---|---|---|
| A | Wording only | the note says "Code could not run this item's check" when the result is `None` (`:12587`) | the header still says "built but failing"; Adaptation still asked to fix; the limit question still opens | S |
| B | Own label, row still failing | A, plus a carrier, plus a new status in `_item_status`, a `GAP_KINDS` entry and a `STILL` entry, so the header counts "N built, check could not run" apart | run flow is unchanged: not workable, sent to Adaptation, same-failure limit. The count is honest, the loop is not | M |
| C | Reuse "built, not checked yet" | A, plus a carrier, plus `_item_status` / `_open_list` give these rows the existing kind | the closing sentence must be reworded (page rule in section 2); "Leave out" is no longer offered for them; flow unchanged as in B | M |
| D | B or C, plus the flow | not-run rows are left out of Adaptation's OPEN AUDIT FINDINGS and of `_learn`, and do not count in `failure_signature`; Identity is told what could not run and why; the folder condition (`:14684-14690`) is treated the same | needs a decision on what the run does next (retry the install, ask the owner, end with open items); touches text that reaches prompts (D249); largest test surface | L |
| E | Reuse PASS_WITH_WARNING | a not-run check lets Audit's pass stand, with a warning | D470 rejected exactly this. A run can end "Done" with tests never rerun, and a real run can start on unproven code. The receipt condition at `:12576` would have to cover it | M |

## 4. Prompts and goldens
- `tests/engine/golden/prompts_*.json` hold hashes of every model call of seven offline scenarios (`tests/engine/test_engine_prompts.py:30`, `:132`): brewlab (two), realization, prd, design_docs, template_library, agent_answer. None of the label words occurs in `tests/engine/golden/` (grep: 0 hits).
- No scenario is a folder output, so the `test-passed` path (producers 1 to 4) is not in the goldens.
- Risk: the website scenarios carry the code-made render-check item (`j2.py:369`, `:7279`). On a machine without a browser producer 5 fires, and the row's verdict and note reach Identity's and Adaptation's prompts (`:8217`, `:8752`). A candidate that changes that row changes those hashes there. Whether the goldens were recorded with a browser is not verified.
- Candidates A to C change no fixed prompt text. D does (what Identity and Adaptation are told), so D249 applies: the patch says "prompt-changing" and the goldens are re-recorded by their recorder.
- `tests/ui/fixtures/j2/` (golden-simple.json, golden-agent.json, state.json and four more) contain these labels as saved data. They move only if the page's render changes.
- `tests/engine/legacy/j2_flow_test.py:2201`, `:3416-3431`, `:3497-3506` assert the exact list statuses and the header. A new kind must keep them true for real failures.

## 5. Tests nearby and a failing-first test, offline

| test or helper | file:line | use |
|---|---|---|
| `folder_run`, `chk` | `tests/engine/test_run_blockers.py:856-881`, `:21` | a folder charter with a `test-passed` item, covered by the done W-1; sets `J2_SANDBOX=0` |
| `audited(run)` | `tests/engine/test_run_blockers.py:841-848` | runs the real gate over passing rows and appends the audit |
| `audit_passes(run, monkeypatch)` | `tests/engine/test_run_blockers.py:1278-1285` | Audit's whole turn (`_turn_audit`) with a made-up reply |
| `check_record("audits.json", saved)` | `tests/engine/test_run_blockers.py:13`, `:1314`, `:1338` | proves the saved rows are valid library records |
| `doc_run`, `site_run`, `passing_rows` | `tests/engine/test_run_blockers.py:78-90`; `tests/engine/test_engine_patches.py:2473`, `:2581` | the gate on a document or a page |
| gate tests that pin today's results | `tests/engine/test_run_blockers.py:106-108`, `:205-212`, `:215-225`, `:912-925`; `tests/engine/test_engine_patches.py:2585-2598` | must stay green for checks that ran and failed |
| `test_p54_item_*` | `tests/engine/test_run_blockers.py:1396-1658` | findings to items; `:1639` checks the files are valid records |
| install tests | `tests/engine/test_install_no_packages.py:41-164`; `tests/engine/test_engine_patches.py:4488-4597` (`j2env`, `env_run`) | a real not-installed environment, if the test should not patch `sandbox_rerun` (fixtures not read in detail) |
| patch table pin | `tests/engine/test_engine_vendor.py:195`, `:203` | a new P number must be added here |

Sketch of a failing-first test (made-up data, no network, no model):
1. `run = folder_run()`.
2. `monkeypatch.setattr(j2ft, "sandbox_rerun", lambda *a, **k: {"pass": None, "exit": None, "evidence": "the test was not rerun: its packages are not installed yet"})`.
3. `row = audited(run)[TEST]`. Today: verdict BLOCKED_BY_EVIDENCE and a note starting "Code ran this item's check". Assert what the spec decides instead.
4. `run._identity_limit({"reason": "x"})`, then read the last chat text. Today it holds "(built but failing)". Assert the spec's label and header count.
5. A second case with the test file exiting 1 (`folder_run(test=...)`, as `:912`) must still read "built but failing".
6. `check_record("audits.json", ...)` on the saved file.
7. Other producers without patching: `run.out["test_runner"] = None` (producer 4); a page run with `mech = {}` and a `render-check` item (producer 5).

`tests/engine/test_audit_input_cut.py` is not on this branch (it is on `origin/fix/audit-input-cut`).

## 6. Overlap with the open PR #244 (`origin/fix/audit-input-cut`, 8d470591, D476 / P58)
Its merge base is ff2ff094. It changes 14 files (+1886 -25).

| file both would change | #244 | B3 |
|---|---|---|
| `scripts/vendor_j2.py` | P58 edits and note | a new patch and note |
| `sutra_app/engine/j2.py` | `_out_files` (new), `pack_files` (new), `_audit_text` (new), the `_out_text` area (near `:12175-12190`) and one line of `_audit_doc` (near `:14770`) | `_item_check_gate`, `_item_status`, `GAP_KINDS`, `STILL`, maybe `_folder_condition`, `_turn_adaptation`, `_learn`, `failure_signature` |
| `sutra_app/engine/VENDORED.md` | P58 row | a new row |
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | D476 | a new D |
| `tests/engine/test_engine_vendor.py` | the patch range and names (`:195`, `:203`) | the same lines |

No function B3 needs is changed by #244. The conflicts are textual: the patch tables, the decision files and the vendor test's range line.

| ref | highest D | highest P |
|---|---|---|
| origin/main (ff2ff094) | D475 | P57 |
| origin/fix/audit-input-cut | D476 | P58 |

If #244 lands first, B3 takes D477 and P59. Take the numbers at merge time.

## 7. Sizes, risks, open questions

Sizes are in the candidate table (A: S; B, C, E: M; D: L). Each engine change is an Edit in `scripts/vendor_j2.py`, the same text in `j2.py`, a row in `VENDORED.md`, a D entry in both decision files and tests.

Risks, ranked:
1. Label without flow (B, C): the header is honest but the run still loops to Adaptation and the same-failure question.
2. Passing what was not proven (E): reverses a decision D470 recorded as rejected.
3. Library records: a new verdict or field fails `check_record` until `sutra_app/library/evaluation.py` changes.
4. Golden hashes on a machine without a browser (section 4).
5. The page's question rule for a new closing sentence (section 2).
6. Merge order with #244 (section 6).

Open questions for the owner:
1. Is a row whose check could not run failing, or neither passing nor failing? This picks between B/C/D and E.
2. What should the run do when only not-run checks are left: try the install again, ask, or end "Done with open items" naming them?
3. May a real run start while an item's own test could not be rerun?
4. Should Adaptation ever see a not-run row? If yes, with what instruction?
5. Which producers count: all nine, or only the environment ones (1 to 4)? A missing browser (5 to 7) is a machine fact, not a build fact.
6. Is the folder condition "test-passed" (`j2.py:14684-14690`) in scope?
7. Is a new verdict in the library acceptable, or must the fix stay inside the existing eight?
8. Should "Leave out" be offered for an item whose check could not run?

Not verified:
- No test, gate or `vendor_j2.py --check` was run.
- Whether any golden scenario reaches a `None` result at the gate, and whether the goldens were recorded with a browser.
- Whether `deed-send` can be an item check type (producer 8).
- The `j2env` / `env_run` fixtures and whether they can make a not-installed environment without the network.
- The full list of tests that assert BLOCKED_BY_EVIDENCE for a `None` result.
- Reports and exports beyond `_metrics` and `check_summary` (`engine/host/export.py`, `j2_agent_views.py`, `j2_artifacts.py` read audits.json; their label handling was not read line by line).
- The run evidence was not re-read; it is quoted from the earlier analysis.
- `docs/ai/analysis.md` was not edited. One fact in it is stale for this task: its engine slice says the vendor test pins "P1..P55 now, without P52 and P53". At ff2ff094 the pin is P1 to P57 without 6, 13, 20, 32, 36 to 40, 44, 45 and 53 (`tests/engine/test_engine_vendor.py:195`); P52 is present.
