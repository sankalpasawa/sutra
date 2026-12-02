# Spec: a check that did not run is not a failed build
Status: Refined   |   Task: untested-not-failing   |   Date: 2026-12-02   |   Decision: D??? (working number D477)   |   Patch: P??? (working number P59)

Inputs: the owner's report of bug B3, the owner's six decisions and the owner's answers to Q-1 to Q-7 (both listed below), stage 1's `impact.md` in this folder, the code at ff2ff094 on the branch `fix/untested-not-failing`. Paths are under `sutra-pro/`. `j2.py` means `sutra_app/engine/j2.py` (vendored: every change is a numbered patch, see Constraints). `runenv.py` means `sutra_app/engine/runenv.py`. `evaluation.py` means `sutra_app/library/evaluation.py`. `llm.py` means `sutra_app/engine/llm.py`. Every line number was read at ff2ff094. Nothing was run.

## Problem

Code runs each done-when item's check after Audit passes the item. A check can end three ways: it passed (`True`), it ran and failed (`False`), or it did not run (`None`). The gate treats the last two as one. A check that did not run becomes a failed row with the note "Code ran this item's check ...", the item is listed as "built but failing", Adaptation is asked to fix it, two such audits read as "the same failure came back twice", and a lesson about a "fix" can be saved when the check later runs.

Run evidence, quoted from stage 1's earlier analysis of run R3 (`~/Downloads/sutra-run-blockers-logs/sutra-pro-pulse-run-bugs/impact.md`, section B3, made at b255deb1; not re-read here):
- receipts.jsonl: "`test-passed` pass true for W-8 to W-14"; "`env_install` exit 1"; "then W-15 to W-19 `test-passed` with `pass: null`, "the test was not rerun: its packages are not installed yet"".
- audits.json v17 and v19: "14 rows BLOCKED_BY_EVIDENCE, notes "Code ran this item's check (test-passed): the test was not rerun ..." with Audit's own passing note kept inside".
- events.jsonl:1881, Identity: "Still not right (17: 16 built but failing, 1 not proposed)".

## Goals

- A check that did not run is told apart from a check that failed, in a field code writes, from the gate to the last reader.
- The Requester reads a true label: "check could not run because ..." or "could not be checked: ...", never "built but failing".
- Adaptation is asked for a fix only when the build stopped the check.
- A check the machine stopped is never "the same failure twice", and no check that did not run is ever a lesson.
- The folder's necessary condition "test-passed" follows the same rules.
- A check that did not run is still not a pass. No run ends "Done:" on it.

## Non-goals

- Timeouts. A test stopped at its time limit stays a real failure (owner, decision 3).
- PASS_WITH_WARNING for a check that did not run. D470 rejected it (`docs/DECISIONS.md:3368`).
- Trying an install again, or any new retry loop.
- Any change to when an install is started or how it is recorded (D447, D469, D474).
- The condition a real-run receipt adds at the gate (`j2.py:12576-12580`). It is not changed.
- Bugs B1, B2 and B5 to B13 of the earlier analysis.
- `prototypes/j2` (AGENTS.md "Stay in `sutra-pro/`").
- The page's HTML and JavaScript (`sutra_app/ui/`). The page keeps reading `r.pass` and the chat text as it does.
- The builder path. It already keeps "could not run" apart from "failed" (`j2.py:14323-14325`).
- Any change to fixed prompt text.
- Any change to the library's records (`sutra_app/library/`). The owner's answer to Q-1 makes it unnecessary.
- The sandbox's refusal command and the page conditions N2 and N3 (Q-9, Q-10): both stay as they are. The owner accepted both defaults on 2026-12-02; each is a known limit ("Known limits") and a follow-up ticket in this folder (`ticket-sandbox-cannot-start.md`, `ticket-page-conditions-no-browser.md`).

## The owner's decisions (fixed)

| # | decision |
|---|---|
| 1 | A check that did not run gets its own status, its own entry in `GAP_KINDS` and `STILL`, and its own count in the "Still not right" header. The row is still not a pass. Such rows are kept out of `failure_signature` and `_learn`. The folder condition "test-passed" no longer treats a rerun that did not run as a failed test. No prompt text changes unless decision 2 needs one. Amended by the answer to Q-3: build-class rows stay in `failure_signature`, under their cause code |
| 2 | Split by cause. The build caused it: it stays a finding for Adaptation, labelled "check could not run because <reason>". The machine caused it: it is not sent to Adaptation; it is reported as "could not be checked" with the reason |
| 3 | Every listed cause counts as "did not run". A timeout stays `pass: False` |
| 4 | The folder condition is in scope |
| 5 | "Did not run" and its cause go in an existing field first. A change to the library's closed records only if unavoidable, and then optional and additive, with the reason written here |
| 6 | Before the design is final, say which golden scenarios reach a check that did not run at the gate |

## The owner's answers to the open questions (2026-12-02, fixed)

| question | answer | where it lands |
|---|---|---|
| Q-1, the carrier | Changed from the draft's default. The cause is carried in the audit's open `mechanical` object. A library field only if the folder condition cannot use `mechanical` | "Where 'did not run' is stored". The folder condition can use it, so there is no library change |
| Q-2, a failed install | Changed. An install that fails with a numeric exit code is class "machine", shown as "could not be checked: install failed (exit N)". Class "build" only for a `requirements.txt` with invalid lines | the producer table, rows 1a and 1c; S-2; AC-7, AC-8 |
| Q-3, the repeat question | Changed. Build-class rows still count for the same-failure-twice question, compared by cause code (the same item with the same cause code twice is the same failure). Only machine-class rows are left out. The empty-signature rule stays | FR-15, FR-16; AC-4 |
| Q-4 | As the draft: no "Leave out" for a machine-class item | FR-13 |
| Q-5 | As the draft: no real run while a check did not run | FR-6 |
| Q-6 | As the draft: a test that crashes on import stays a real failure | "Not 'did not run'" table; AC-11 |
| Q-7 | As the draft: the runner's generic `except` is machine (`check_error`) | producer table, row 9 |

## The owner's conditions on the approved plan (2026-12-02, fixed)

| # | condition | where it lands |
|---|---|---|
| 1 | Fail fast: the six earlier patches are amended and the vendor script is run before any new code is written | plan.md T0 |
| 2 | A run that ends with a check that could not be run saves no playbook. Its milestone email may be sent and says "Done with open items" | FR-30, FR-31; AC-28, AC-29 |
| 3 | A `requirements.txt` that parses and pins a package or version that does not exist is a build fault. Detected from pip's output holding "No matching distribution" or "ResolutionImpossible" and no sign of a network problem (C4), once, where the output is in hand, and kept as a field of the install's receipt | producer table, row 1c-pin; FR-29; AC-27 |
| 4 | Q-9 accepted as a known limit, with a ticket | "Known limits"; `ticket-sandbox-cannot-start.md` |
| 5 | Q-10 accepted as a known limit, with a ticket | "Known limits"; `ticket-page-conditions-no-browser.md` |
| 6 | The two changes that reach an audit saved before this change are accepted and recorded: two empty signatures are no longer "the same failure" (a fix: an empty signature equal to another empty one was a false "same failure"), and an unavailable render check's own line counts as machine | FR-16, A-4; D???'s text |
| 7 | `D???` and `P???` in `docs/ai` and commit messages; the working numbers D477 and P59 in the files code reads | Constraints |
| 8 | The golden check before and after the patch | plan.md T0, T3 |
| 9 | `implementation.md` counts the requirements and lists what was cut, merged or added | plan.md T3 |

## User scenarios

| # | scenario | today | after |
|---|---|---|---|
| S-1 | The sandbox is on and the test rerun has no sandbox command, or the command cannot be started | "built but failing"; Adaptation proposes a fix; after two audits the "same failure" question | "could not be checked: no sandbox command is set on this computer" (or "... the test could not be started on this computer"); no fix asked; when nothing else is open the run ends "Done with open items" and names the item. See Q-9: since D462 the app's own sandbox command is never empty, so in the app this scenario is reached only through a command that cannot be started |
| S-2 | pip exits 1 on the built `requirements.txt`; the tests cannot be rerun | 14 rows "built but failing" (run R3) | "could not be checked: install failed (exit 1)"; no fix asked; it is not a repeat failure; when nothing else is open the run ends "Done with open items" |
| S-2b | The built `requirements.txt` has a line code will not install; the tests cannot be rerun | "built but failing" | "check could not run because its requirements.txt has lines that cannot be installed"; Adaptation gets the finding with a true note; the same cause twice is the same failure |
| S-2c | The built `requirements.txt` parses and pins a version that does not exist (`requests==99.0`); pip exits 1 with "No matching distribution" | "built but failing" | "check could not run because its requirements.txt names a package or version that does not exist or cannot be installed with the others"; a finding for Adaptation, as S-2b |
| S-3 | The built test exits 1 | "built but failing" | unchanged |
| S-4 | The built test runs past its time limit | "built but failing" | unchanged |
| S-5 | An item's check target is written so that no build could pass it (D470) | PASS_WITH_WARNING, one chat warning | unchanged |
| S-6 | A folder's condition "test-passed" cannot rerun the test | "not met", sent to Adaptation as NOT_MET, counted in the repeat signature | listed as "could not be checked" or "check could not run", by the same split; still not met for "Done:" |

## Current behaviour

| # | behaviour | evidence |
|---|---|---|
| C-1 | `_run_item_check` returns `{"pass": True, False or None, "evidence"}`; `None` means did not run | `j2.py:12525-12546` |
| C-2 | The gate runs only on rows Audit passed. A result that is not `True` is first read through `repaired_checks` and `target_ok` (D470). A malformed target that nothing repairs and no failing receipt makes PASS_WITH_WARNING | `j2.py:12559-12583` |
| C-3 | Every other result that is not `True` becomes `verdict: BLOCKED_BY_EVIDENCE`, `pass: False`, note "Code ran this item's check (type): evidence. (Audit's own note: ...)". `None` and `False` are not told apart from here on | `j2.py:12584-12589` |
| C-4 | The real-run receipt is read only when the target is malformed or the check passed | `j2.py:12576` |
| C-5 | `workable()` lists every row with `pass` false; for a page whose render check is not available it adds its own line "render check didn't run, ..." | `j2.py:3638-3639`, `:3651-3652` |
| C-6 | `failure_signature` is `criterion|verdict` of every row that does not pass, the render problems, and `id|evidence` of every blocking condition | `j2.py:3677-3680` |
| C-7 | Two audits with equal signatures and a non-empty `workable()` open the limit question "The same failure came back twice in a row". Two empty signatures are equal too | `j2.py:8165-8166`, `:8183-8189` |
| C-8 | Adaptation's OPEN AUDIT FINDINGS are every row that does not pass and is not accepted, plus every blocking condition as NOT_MET. The hand-off text carries every `workable()` line | `j2.py:8556-8561`, `:8752`, `:8260-8262` |
| C-9 | The offline mock of Adaptation proposes "Fix item n" for each such finding | `j2.py:8617-8620` |
| C-10 | `_learn` takes every row that did not pass before and passes now as a fix that worked. It runs only with memory on | `j2.py:14895-14897`, `:14551-14552` |
| C-11 | `_item_status` gives "built but failing" for any open item a done workflow covers. `gap_kind` gives "built but failing" for any ending not in `GAP_KINDS`; a status with a free reason is matched by its code-written start, as `REJECTED` is | `j2.py:7808-7825`, `:2612-2630` |
| C-12 | The list shows `name (status)`. "Leave out" offers every row whose status is not "built, not checked yet". The header counts kinds. One closing sentence exists: "Some parts were built after the last check, so they're not checked yet." | `j2.py:7853-7855`, `:7967-7971`, `:2669-2684` |
| C-13 | The page takes the last line above the options as the question unless it starts with "-", "Still not right", "Some parts" or "I couldn't tell" | `sutra_app/ui/static/js/chat_view.js:122`, `sutra_app/ui/pages/j2_ui.html:1022` |
| C-14 | A run whose only gaps are items blocked on the Requester ends at once, "Done with open items", with no Identity, Adaptation or Audit call (D433, beta fix d) | `j2.py:8150-8157`, `docs/DECISIONS.md:3061` |
| C-15 | `_goal_done` writes "Done with open items" only when a real run is open, a builder's item is open, or `workable()` is non-empty after a real run was done. Otherwise the outcome is the form's "Done: ...". It starts a planned real run that has not run, whatever the audit says | `j2.py:7892-7905`, `:7878`, `:6797-6805` |
| C-16 | The folder condition "test-passed" returns `met = rr["pass"] is True`; for `None` the evidence is the rerun's own sentence. `blocks(c)` is "not met and not a warning" | `j2.py:14684-14690`, `:2366-2368` |
| C-17 | `check_summary` (a document's limit message) lists every row that does not pass after "Still failing:" | `j2.py:3671-3673`, `:8036-8037` |
| C-18 | `Finding` and `ConditionResult` are closed (`extra="forbid"`). The audit's `mechanical` is an open JSON object (at most 500 keys per object, 32 levels) | `evaluation.py:84-100`, `:131-142`, `:173`; `sutra_app/library/base.py:64-65`; `sutra_app/library/types.py:72-97` |
| C-19 | Identity's and Adaptation's prompts copy a fixed list of row keys. Audit's page prompt prints `mechanical` whole, before the gate runs; Audit's document and folder prompt does not print it | `j2.py:7547`, `:8556`, `:14654`, `:14759` |
| C-20 | A failed install tells the builder "Fix requirements.txt", writes an `env_install` receipt with `requirements_sha256`, `ok` and `exit`, and is not tried again for that file in this run. A plan that has a problem (no interpreter, bad lines) is skipped without a receipt | `j2.py:6722-6743`; `runenv.py:152-155`, `:192-198`, `:233-237` |
| C-21 | At the rerun, a failed install and an install never tried give the same sentence, "its packages are not installed yet": `sandbox_rerun` sees the plan only, not the run's memory | `j2.py:764-769`, `:1140-1142` |
| C-22 | A requirements.txt that names no package has no plan since D474, so it no longer reaches C-21 | `runenv.py:139-140` |
| C-23 | `mechanical` today: for a page it is the render check's own record (`available`, `note`, the widths, `js_errors`, `design`, ...), made new for each audit; for a document or a folder it is `{}`. The gate is given that same object, and the audit keeps it | `j2.py:14520-14530`, `:14600`; `sutra_app/engine/j2_check.py:172-177` |
| C-24 | Every reader of `mechanical` asks for named keys, so one more key changes none of them: `workable`, `failure_signature`, `_open_list`, `only_tbc`, `_learn`, `_metrics` (`j2.py:3650-3653`, `:3679`, `:8112-8113`, `:8181-8182`, `:14899-14901`, `:14953-14954`), `sutra_app/engine/fnodes/registry.py:229`, `sutra_app/engine/j2_agent_views.py:421-437` (passes it on whole), `sutra_app/engine/rehydrate.py:330-334` (restores audits as saved). One reader tests it for emptiness: `fnodes/registry.py:647-649` answers "no render measurements" for an empty `mechanical`, and "no design problems measured" once a folder's audit holds the new key. The page reads only `_metrics`' list (`sutra_app/ui/pages/j2_ui.html:1954`) | as named |
| C-25 | The orchestrator rewrites the engine's "Still not workable" lines for the owner: it drops the head `done-when item <n>`, a bracket right after it, and the head `necessary condition <id> not met`; it keeps the text after the colon, with a bracket at its end unless that bracket holds an id or a word in capitals | `sutra_app/orchestrator/stopwords.py:63-77` |

### Every producer of "did not run", its cause code and its class

"Build" means a fact code recorded shows that a file the build wrote stopped the check. Everything else is "machine". The class is set by the code site that returns the result, or from the fields named in the table. No evidence text is read (D433; D470 "Rejected", `docs/DECISIONS.md:3368`). The Requester reads `check could not run because <reason>` for the build class and `could not be checked: <reason>` for the machine class.

| # | producer | site | cause code | class | reason the Requester reads |
|---|---|---|---|---|---|
| 1a | environment not installed: the plan's `bad` list is not empty | `j2.py:1141-1142`; `runenv.py:152-153` | `env_bad_lines` | build | its requirements.txt has lines that cannot be installed |
| 1b | environment not installed: the plan has a `problem` and no bad line (no Python to make it with) | `j2.py:1141-1142`; `runenv.py:88-101`, `:154-155` | `env_no_python` | machine | no Python was found on this computer to install its packages |
| 1c-pin | environment not installed: the latest `env_install` receipt for the plan's `hash` has `ok: false` and `bad_pin: true` (condition 3) | `j2.py:1141-1142`, `:6730-6743` | `env_bad_pin` | build | its requirements.txt names a package or version that does not exist or cannot be installed with the others |
| 1c | environment not installed: that receipt has `ok: false`, no `bad_pin`, and `exit` a number N (every other failed install) | `j2.py:1141-1142`, `:6730-6743` | `env_install_failed` | machine (Q-2) | install failed (exit N) |
| 1d | as 1c with `exit: null` (the install ran past its time or could not start) | `runenv.py:233-237` | `env_install_stopped` | machine | the install of its packages did not finish |
| 1e | environment not installed and none of 1a to 1d (no install on record) | `j2.py:1141-1142` | `env_not_installed` | machine | its packages are not installed |
| 2 | the sandbox is on and the sandbox command is empty | `j2.py:1133-1134` | `no_sandbox_command` | machine | no sandbox command is set on this computer |
| 3 | the sandbox or the test could not start (OSError) | `j2.py:1164-1166` | `could_not_start` | machine | the test could not be started on this computer |
| 4 | the form names no test runner | `j2.py:12539-12540` | `no_test_runner` | machine | this kind of output has no test runner |
| 5 | the render check is not available | `j2.py:12534-12535` | `no_browser` | machine | the browser check did not run on this computer |
| 6, 7 | a tap-targets or behaviour-steps check that `run_check` returns with `pass: None` (no browser, or no result for a step) | set once, where `_run_item_check` takes `run_check`'s result (`j2.py:12544`); the producers are `j2.py:1736-1737` and `sutra_app/engine/j2_check.py:481`, `:524` | `no_browser` | machine | as 5 |
| 9 | any exception in the runner, when D470 does not turn the row into a warning | `j2.py:12545-12546` | `check_error` | machine | code could not run the check |
| - | a result with `pass: None` and no cause (a stub, a future producer), and a cause code that is not in this table (a file written by a later version) | - | `check_error` | machine | code could not run the check |

How the unclear ones are classed, and why:

- 1c is "machine" by the owner's answer to Q-2. pip's exit code does not say whether the package or the network was at fault, and run R3's own failure was a permission error inside pip.
- 1c-pin is "build" by the owner's condition 3. pip gives no exit code of its own for a pin that does not exist (it exits 1, as for a network fault), so this one rule reads the installer's output for two fixed markers, "No matching distribution" and "ResolutionImpossible" (one named constant, `PIP_NO_SUCH_PIN`). It is read once, in `_env_install`, where pip's output is in hand, and the answer is kept as the field `bad_pin: true` of the `env_install` receipt; every later reader uses the field. It reads no word of the brief, of a model's reply or of a built file. The cause code is a new one, `env_bad_pin`: the sentence of `env_bad_lines` ("lines that cannot be installed") is about lines code refuses to hand to pip, and would be untrue for a line that parses, and for two pins that each exist and cannot be installed together. The builder is still told "Fix requirements.txt" at build time, as today (`j2.py:6740-6743`); that is not changed.
- 1a is "build": the plan's `bad` list is made from the built file's own lines (`runenv.py:102-114`).
- 1d and 1e are "machine": no recorded fact points at the build. 1c to 1e need the receipt file, not the run's memory (`env_why`, `j2.py:4111`), because memory is gone after a restart (`sutra_app/engine/rehydrate.py:61-62`). A follow-up run copies receipts.jsonl (`j2.py:6606-6608`).
- 3 is "machine". The runner's program is the form's (`["python3", "{target}"]`, `sutra_app/engine/artifacts/types.json:47`) or the environment's Python, never a file the build names.
- 4 is "machine" in the owner's sense: the output's form decides it, not the build.
- 5 to 7 are "machine" by decision 2. Known limit: "Chrome ran but the page never reported" (`j2_check.py:281`, `:588`) can also come from a page that hangs; no field tells the two apart.
- 9 is "machine" (Q-7). D470's path is untouched: a malformed target that nothing repairs still becomes PASS_WITH_WARNING before this class is ever looked at (C-2).
- Producer 8 of stage 1's table (`deed-send`, `sutra_app/engine/j2_send.py:250`, `:264`) cannot be an item check: no form lists the type, and `_item_checks_from` keeps only the form's types and `real-run` (`j2.py:12368-12377`; `artifacts/types.json:23`, `:28`, `:48`, `:65`, `:100`).

### Not "did not run": these stay real failures

| case | site | today |
|---|---|---|
| a test that runs past its time limit | `j2.py:1160-1163` | `pass: False` |
| a test that crashes on import, or any test that exits with another code than 0 (Q-6) | `j2.py:1158-1159` | `pass: False`, with the exit code |
| a test target that is not a file in the folder | `j2.py:1135-1136` | `pass: False` |
| `run_check`'s own `except (OSError, ValueError)` | `j2.py:1774-1775` | `pass: False` |
| an item with no check | `j2.py:12562` | `pass: False`, "this item has no runnable check" |
| a real run that did not pass | `j2.py:12529-12532`, `:12577-12580` | `pass: False` |
| the sandbox's refusal command: the bundled sandbox cannot start, so a stand-in prints why and exits 1 (Q-9) | `llm.py:203-222`; `j2.py:1152-1159` | `pass: False`, "... exited 1 in the sandbox (the sandbox runtime cannot start: ...)" |

## Where "did not run" is stored

The owner's answer to Q-1: in the audit's existing open `mechanical` object. No library record changes.

Shape. One key, `not_run`, present only when at least one check of this audit did not run:

```
"mechanical": {
  ... the render check's own keys, as today (a page), or nothing (a document, a folder) ...,
  "not_run": {
    "F-2": {"cause": "no_sandbox_command"},
    "F-5": {"cause": "env_install_failed", "exit": 1},
    "C2":  {"cause": "env_bad_lines"}
  }
}
```

| part | rule |
|---|---|
| key of the map | the row's `id` (`F-<n>`) or the condition's `id` (`C2`, `N1`). The two forms cannot be equal: a finding id holds a hyphen, a condition id does not (`evaluation.py:135`; `sutra_app/library/types.py` `FindingId`); row ids are unique in an audit (`evaluation.py:186-192`) |
| `cause` | one cause code of the producer table. The class and the reason sentence are looked up in one code table, so a wording change needs no change to a saved file (A-3) |
| `exit` | only for `env_install_failed`: the install's exit code, for the label |
| who writes it | code only: the gate for a row, the folder condition's check for a condition. Never a model |
| when it counts | only while the row does not pass and the condition is not met. An entry for a row that passes (a settled dispute, a later receipt) is ignored |
| an audit without the key | every audit saved before this change. It has no not-run row and no not-run condition: every row and condition reads exactly as today |
| lifetime | each audit's `mechanical` is made new (C-23), so a check that ran in a later audit has no entry there (FR-7) |

Can the folder condition use it: yes. The condition is checked before the audit's `mechanical` exists (`j2.py:14519-14520`, `:14726`), so the condition's check keeps its entry on the run object for the length of Audit's turn, and Audit's turn moves it into `mechanical`. Nothing is added to the condition itself, to conditions.json or to any prompt. No library change is needed, so NFR-4 of the draft is removed.

Why the existing row fields cannot carry it (kept from the draft, for the record): `pass: None` has one value for two classes and breaks `check_summary`'s sum (`j2.py:3664`) and the page's count (`j2_ui.html:4608`); `note` is Audit's on every other row; `verdict` BLOCKED_BY_EVIDENCE also means "no finding", "pass without evidence" and "no runnable check" (`j2.py:14470-14475`, `:12562`); `severity`, `confidence`, `needs_requester_fact`, `audit_id`, `forced_test`, `real_verdict` each have their own meaning; the gap text's ending stores nothing.

What the choice costs, as the draft said for option B: an item's state lives beside its row, not on it, so every reader goes through one helper ("the not-run entry of this row or condition in this audit, or none"). The requirements below say "the row's cause" and mean that helper's answer.

## Functional requirements

The gate and the row

- FR-1. Every result with `pass: None` carries its cause code from the site that made it (producer table). For 1a to 1e the code is decided from the plan's `bad` and `problem` fields and the latest `env_install` receipt row for the plan's `hash` (its `ok` and `exit`), in the order 1a, 1b, 1c-pin (the receipt's `bad_pin`), 1c, 1d, 1e. For 6 and 7 the code is set once, where `_run_item_check` takes `run_check`'s result; `run_check` and `j2_check.py` do not change.
- FR-2. A `pass: None` result without a cause code is `check_error`. So is a saved cause code that is not in the table.
- FR-3. When the gate reaches its last branch (`j2.py:12586`) with a result whose `pass` is `None`, the row keeps `verdict: BLOCKED_BY_EVIDENCE` and `pass: False`, its note is `Code could not run this item's check (<type>): <evidence>. (Audit's own note: <note or none>)`, and the audit's `mechanical.not_run` holds the row's entry under the row's id.
- FR-4. When that result's `pass` is `False`, the row is exactly as today: note "Code ran this item's check ...", no entry.
- FR-5. D470 is unchanged: `repaired_checks` and `target_ok` run first; a malformed target that nothing repairs gives PASS_WITH_WARNING with the same chat warning, note and event; a repaired check that then does not run is a not-run row with that check's cause.
- FR-6. The real-run receipt condition (`j2.py:12576-12580`) is unchanged: it is not read for a not-run result. No real run starts while the latest audit holds a machine-class row or condition, or (for a page) an unavailable render check (Q-5): the run ends with the real run named as not run (FR-22). A build-class row holds a real run back as any failing row does today.
- FR-7. A row whose check ran in a later audit has no entry in that audit.

Labels

- FR-8. `_item_status` gives a not-run item one of two statuses, read from the row's cause in the latest audit: build class `check could not run because <reason>`; machine class `could not be checked: <reason>`. The reason is the table's sentence for the code. Two statuses come first, as today: "built, not checked yet" (built after the last audit) and "not built" (funded work that covers the item is still to be built). The not-run status comes before "built but failing", "unfunded", "rejected by the validator" and "not proposed".
- FR-9. The list line is `<name> (<status>)`, for example `item 2 Tests pass (could not be checked: no sandbox command is set on this computer)`.
- FR-10. The header counts two new kinds, `check could not run` and `could not be checked`, matched by the code-written start of the status as `REJECTED` is (a free reason cannot be an ending in `GAP_KINDS`). Example: `Still not right (4: 1 built but failing, 2 check could not run, 1 could not be checked):`. A real failure is still counted as "built but failing".
- FR-11. When the list holds at least one machine-class entry, one closing line follows it: `Some parts could not be checked on this computer, so they are not confirmed.` It starts with "Some parts" (C-13). The existing closing line is unchanged and may stand beside it.
- FR-12. `still()` gives `its check still could not run` for the build class and `still not checked` for the machine class.
- FR-13. "Leave out" offers a build-class item as it offers a failing one. It does not offer a machine-class item (Q-4).
- FR-14. `check_summary` lists not-run rows after `Could not be checked:` and not after `Still failing:`. Its counts are unchanged.

The flow

- FR-15. `failure_signature` has no entry for a machine-class row or condition. A build-class row is in it as `<criterion>|<cause code>`, a build-class condition as `<id>|<cause code>` (Q-3). Every other row and condition is in it as today.
- FR-16. Two audits are not "the same failure twice" when the later one has no entry in its signature. So rounds with only machine-class rows never open the repeat question; two audits with the same item and the same build cause code do.
- FR-17. `_learn` leaves out every earlier row that has a cause, of either class.
- FR-18. Adaptation's OPEN AUDIT FINDINGS leave out machine-class rows and machine-class conditions. Build-class rows stay, with the note of FR-3; build-class conditions stay as NOT_MET with the rerun's own sentence. The offline mock therefore proposes no "Fix item n" for a machine-class row.
- FR-19. The hand-off text to Adaptation ("Not workable yet: ...", `j2.py:8260-8262`) leaves out the lines of machine-class rows and conditions, and the line of a render check that is not available (C-5, A-4).
- FR-20. Identity's findings still hold every row, with its verdict and note. No key is added to them.
- FR-21. When the latest audit is not workable, and every line of `workable()` (with accepted and blocked items set aside, as C-14 does) is a machine-class row, a machine-class condition or the unavailable render check's own line, and no builder's item is open but the blocked ones: the run ends at once. One system line: `Everything else is built and passes. What is left could not be checked on this computer, so no fix round is started.` Then the end, through the same ending as C-14. No Identity, Adaptation or Audit call, no retry, no question, no real run.
- FR-22. An ending names a not-run item as `done-when item <n>: <item text> (<status>)` and a not-run condition as `necessary condition <id> not met: <text> (<status>)`, in place of `(F-n BLOCKED_BY_EVIDENCE)` and of the evidence bracket. This is the line `workable()` gives, so it holds for FR-21's ending, for "Finish as it is" and for every other ending that lists `workable()`'s lines (the draft's FR-24, merged). FR-21's outcome starts with `Done with open items:` and the status word is `done_with_open_items`; it is never "Done: ..." (C-15). In a run of several stages, the stage's line says it has open items and names them, and they leave with the stage, so the run's last outcome names them too.
- FR-23. In every other case the flow is today's: a build-class row goes to Identity and then to Adaptation, and the repeat question (FR-16) and the existing cycle, turn and budget limits end a loop (`J2_MAX_CYCLES`, default 6, `j2.py:97`).
- FR-24. Merged into FR-22.

The folder condition

- FR-25. For a rerun that did not run, the folder condition "test-passed" stays `met: False`, keeps the rerun's own sentence as its evidence (`tests/engine/legacy/j2_flow_test.py:4727-4728` pins it), and the audit's `mechanical.not_run` holds its entry under the condition's id. FR-15, FR-18, FR-19, FR-21 and FR-22 apply to it. In the list its status is `could not be checked: <reason>` or `check could not run because <reason>` in place of "failing".
- FR-26. For a rerun that ran, passed or failed or timed out, the condition is exactly as today.

Records

- FR-27. audits.json with not-run rows and conditions of both classes is a valid library record (`check_record`) with the library unchanged. An audit without `mechanical.not_run` reads exactly as before this change.
- FR-28. After a restart from the saved files the labels, the signature and Adaptation's findings are the same as before it.

The owner's conditions

- FR-29. When an install fails (`ok` false) and pip's output (the receipt's `stdout` and `stderr` tails) holds one of the markers of `PIP_NO_SUCH_PIN` ("No matching distribution", "ResolutionImpossible") and none of the signs of a network problem in `PIP_NETWORK` ("connection broken by", "Could not fetch URL", "ProxyError", "SSLError"), `_env_install` writes `bad_pin: true` into that `env_install` receipt. A network sign always wins: without a network pip prints its retry lines and then the same "No matching distribution found", and that install is `env_install_failed` (machine). Any other failed install is `env_install_failed` too. No other receipt gains the key. `_rerun_cause` reads the field, never the text. Such a rerun is `env_bad_pin`, build class, and follows every build-class rule (FR-8, FR-13, FR-15, FR-18, FR-23).
- FR-30. A run that ends while the latest audit holds a machine-class row or condition, or an unavailable render check's line (`_unchecked()` is not empty), saves no playbook.
- FR-31. The milestone email of such a run is still sent (when milestone emails are on). Its subject ends "with open items" and its body has one more line, `Done with open items: <n> could not be checked on this computer.` The line holds a count only, no item text (the email's rule: no link, no address).

## Non-functional requirements

- NFR-1. No fixed prompt text changes. In a run where a check did not run, the data inside four prompts changes; see "Prompts and D249". Check: the prompt and golden tests give the same result before and after, with no golden file changed.
- NFR-2. One decision, D???, has a `## D??? — ...` section in `docs/DECISIONS.md` and an entry in `docs/diagram/decisions.json`. It says it amends D433 (`docs/DECISIONS.md:3054`: "did not run" was one of the three cases turned into BLOCKED_BY_EVIDENCE) and that D249 applies. Check: `tests/test_diagram_decisions.py`.
- NFR-3. `j2.py` changes only as patch P??? in `scripts/vendor_j2.py`, with the same text in `j2.py` and a P??? row in `sutra_app/engine/VENDORED.md` (D13). The vendor tests list the new id and find its mark (`tests/engine/test_engine_vendor.py`, the id-list test and the mark test).
- NFR-4. Removed: no library change (Q-1).
- NFR-5. `sutra_app/engine/fnodes/registry.py` `workable_problems` (a copy of `workable`) gives the same lines as `workable()` for an audit with not-run rows and conditions.
- NFR-6. No owner name, login or absolute home path in any changed file. Check: `tests/test_ownership.py`.
- NFR-7. The new tests are offline: made-up runs in pytest temp folders, no model, no network, no real run folder, no browser, no real install and no real interpreter probe (the environment plan is made up in the test).
- NFR-8. No file under `sutra_app/ui/` and no file under `sutra_app/library/` changes.

## Prompts and D249

D249 (`docs/DECISIONS.md:1766-1770`) lets a recorded patch change what the engine asks the model, says the patch must say so in `VENDORED.md`, and says goldens are re-recorded on purpose only.

| prompt | site | what changes, and when |
|---|---|---|
| Identity at J2.h | `j2.py:8217-8218` | the note of a not-run row reads "Code could not run ..."; the workable lines of not-run rows and conditions carry the status bracket; only in a run with such a row |
| Identity's limit question | `j2.py:8023-8024` | the list entries carry the new statuses; only in such a run |
| Adaptation's proposal | `j2.py:8752`, `:8260-8262` | machine-class rows and conditions are gone from OPEN AUDIT FINDINGS and from "Not workable yet"; for a page whose render check is not available, its line is gone from "Not workable yet" |
| Adaptation's lesson | `_learn`, `j2.py:14895-14897` | not-run rows are gone; only with memory on |

Audit's prompts do not change: the page prompt prints `mechanical` before the gate adds the key, and the document and folder prompt does not print it (C-19).

Cost: the patch's `VENDORED.md` note says "prompt-changing per D249 only in a run where a check did not run or a page's render check is not available; no golden scenario reaches it" (the form P33 used). No fixed sentence of any prompt changes. By reading, no golden moves and nothing is re-recorded (next section). If the prompt tests show a moved hash, that is a finding to report, not a reason to re-record.

## Golden scenarios and a check that did not run at the gate

All eight runs are mock runs (`STUDIO_MOCK=1`, `scripts/record_engine_golden.py:71`; `scripts/record_fn_golden.py:164`). In mock mode Identity's reply has no `item_checks`, and code gives every item `mock_item_check` (`j2.py:7277`, `:252-258`): `file-exists` on the page file for a page, `heading-present` on the first section for a document. The page's gate item gets `render-check` (`j2.py:7279`). Both recorders replace the render check with one that is always available and stub tap targets as available (`record_engine_golden.py:162-169`; `record_fn_golden.py:80-92`). No scenario is a folder and none sets `J2_SANDBOX`. Memory is off, so `_learn` never runs.

| scenario | output | `item_checks` | check types | returns `None` offline | confidence |
|---|---|---|---|---|---|
| `brewlab_fixes0` | website | yes | `file-exists`, `render-check` | no: `file-exists` gives a bool (`j2.py:1704-1708`); the stubbed render check is available | high |
| `brewlab_fixes1` | website | yes | as above | no | high |
| `realization` | website | yes | as above | no | high |
| `agent_answer` | the `realization` run and one question | yes | as above | no | high |
| `template_library` | website from the template library | yes | as above | no | moderate: the template path was not read line by line |
| `prd` | document | yes | `heading-present` | no: no `"pass": None` in the document checks (grep over `j2.py`) | moderate: `doc_check` was not read line by line |
| `design_docs` | PRD, HLD, LLD, then the website | yes | `section-not-empty` for stage goals (`j2.py:3351`); the website as above | no | moderate: `tests/engine/legacy_chain.py` (the old stage planner the recorder swaps in, `record_engine_golden.py:154-158`) was not read |
| fn golden (`fn_atoms_brewlab.json`, `run_events.jsonl`) | the Brew Lab website | yes | `file-exists`, `render-check` | no | high |

Supporting fact: all seven prompt goldens record an outcome that starts with "Done:" (`tests/engine/golden/prompts_*.json`), so no row was blocked in a last audit. The one thing only a run can settle: whether an audit before the last one met the runner's generic `except` (`j2.py:12545-12546`) in the three "moderate" rows. Stage 4 settles it: it runs `scripts/py -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py` before and after the patch, saves both outputs, and passes only when the failing names and error texts are the same and no file under `tests/engine/golden/` changed (plan.md, T0 and T3).

Stage 1's risk 4 (the website goldens meeting producer 5 on a machine without a browser) does not arise: the recorders stub the render check as available.

## Acceptance criteria

New tests go in `tests/engine/test_untested_not_failing.py`. They use `folder_run`, `chk`, `audit_passes` and `check_record` of `tests/engine/test_run_blockers.py`, `site_run` and `passing_rows` of `tests/engine/test_engine_patches.py`, and patch `sandbox_rerun` on the engine module. An audit with a not-run row is made through Audit's own turn (`audit_passes`), because the helper `audited` of `test_run_blockers.py` gives the gate a `mechanical` it throws away (`tests/engine/test_run_blockers.py:845-847`). "Red" means expected to fail at ff2ff094; nothing was run, so the column is expected, not seen.

| # | Given | When | Then | maps to | on ff2ff094 |
|---|---|---|---|---|---|
| AC-1 | `folder_run()`; `sandbox_rerun` patched to return `pass: None` with the cause `no_sandbox_command` | Audit's turn (`audit_passes`) | the test item's row: `BLOCKED_BY_EVIDENCE`, `pass` False, note starts "Code could not run this item's check (test-passed): "; the audit's `mechanical.not_run` is `{"<the row's id>": {"cause": "no_sandbox_command"}}` | FR-3 | red |
| AC-2 | AC-1's run and one more item that really fails | `run._identity_limit({"reason": "x"})` | the chat text holds "(could not be checked: no sandbox command is set on this computer)" and not "(built but failing)" for that item; the header counts "1 could not be checked"; the line under the list starts with "Some parts"; no "Leave out" option names the item; `still()` of its status is "still not checked" | FR-8 to FR-13 | red |
| AC-3 | AC-2's run | Adaptation's turn runs in mock mode, the prompt captured | OPEN AUDIT FINDINGS and "Not workable yet" do not name the machine-class item and do name the failing one; no proposed workflow fixes the machine-class finding | FR-18, FR-19 | red |
| AC-4 | (a) AC-1's audit made twice. (b) An audit with the cause `env_bad_lines` made twice | `failure_signature` of each; then `_identity_audit` | (a) neither signature names the item; no limit question with "The same failure came back twice" is asked. (b) both signatures hold `<the item's text>|env_bad_lines` and are equal; the limit question with "The same failure came back twice" is asked | FR-15, FR-16 | red |
| AC-5 | an earlier audit with AC-1's row; a later audit where the item passes; a done workflow built between them | `_learn(prev, cur)` with the model call recorded | no call is made and no lesson is saved | FR-17 | red |
| AC-6 | AC-1's run, every other item passing, no real run planned | `_identity_audit({})` with the model call recorded | no Identity, Adaptation or Audit call; the system line of FR-21; the outcome starts "Done with open items:" and holds "(could not be checked: no sandbox command is set on this computer)"; the summary's status is `done_with_open_items`; no `real_run` receipt | FR-21, FR-22 | red |
| AC-7 | `folder_run()` with a made-up plan that is not ready (the plan function patched on the engine module, no `requirements.txt` on disk) and a made-up `env_install` receipt row for its hash with `ok: false`, `exit: 1` | Audit's turn, then the limit message and Adaptation's turn | the entry is `{"cause": "env_install_failed", "exit": 1}`; the list says "(could not be checked: install failed (exit 1))"; the row is not in OPEN AUDIT FINDINGS; it is not in `failure_signature`; "Leave out" does not offer it | FR-1, FR-8, FR-13, FR-15, FR-18 | red |
| AC-8 | the same made-up plan with, in turn: a bad line; a `problem` and no bad line; a receipt with `exit: null`; no receipt | Audit's turn; for the bad line also the limit message and Adaptation's turn | causes `env_bad_lines` (build), `env_no_python`, `env_install_stopped`, `env_not_installed` (machine). For `env_bad_lines`: the list says "(check could not run because its requirements.txt has lines that cannot be installed)", the header counts "1 check could not run", the row is in OPEN AUDIT FINDINGS with the note of FR-3, "Leave out" offers it, `still()` of its status is "its check still could not run" | FR-1, FR-8, FR-10, FR-12, FR-13, FR-18, FR-23 | red |
| AC-9 | `folder_run(test="import sys\nsys.exit(1)\n")` | Audit's turn, the limit message, Adaptation's turn | "Code ran this item's check", no entry, "(built but failing)", in the signature as `<text>|BLOCKED_BY_EVIDENCE`, in OPEN AUDIT FINDINGS | FR-4 | green, stays green |
| AC-10 | `sandbox_rerun` patched to return `pass: False` with "ran past 1s ... and was stopped" | as AC-9 | as AC-9 | FR-4, decision 3 | green, stays green |
| AC-11 | a test file that raises ImportError at its first line, really rerun with `J2_SANDBOX=0` | Audit's turn | `pass` False, "Code ran this item's check", an exit code in the evidence, no entry | FR-4, Q-6 | green, stays green |
| AC-12 | producers without a patched rerun: `J2_SANDBOX=1` with the engine's sandbox command patched to an empty string; the process start patched to raise OSError; `run.out["test_runner"] = None`; a page run whose render check is not available, with the gate item; a tap-targets item whose measurement is not available | the gate runs | causes `no_sandbox_command`, `could_not_start`, `no_test_runner`, `no_browser`, `no_browser` | FR-1 | red |
| AC-13 | `sandbox_rerun` patched to return `pass: None` and no cause; and a saved entry whose cause is not in the table | Audit's turn; the label of the saved entry | cause `check_error`, machine class; the label "could not be checked: code could not run the check" | FR-2 | red |
| AC-14 | a folder run whose charter names its test; `sandbox_rerun` patched as in AC-1 | `run._conditions("")`, then Audit's turn with these conditions | the condition: `met` False, evidence starts "J2_SANDBOX_CMD", no new key on the condition; `mechanical.not_run` holds its id; not in `failure_signature`; not NOT_MET in Adaptation's findings; listed with "could not be checked: ..."; with the cause `env_bad_lines` it is in Adaptation's findings and in the signature as `<id>|env_bad_lines` | FR-25 | red |
| AC-15 | the same folder run with a rerun that exits 1 | `run._conditions("")`, then Audit's turn | the condition is as today: not met, evidence starts "code reran the test itself", no entry, in the signature | FR-26 | green, stays green |
| AC-16 | a document item whose check target is malformed and not repairable (as `test_p54` uses) | the gate runs | PASS_WITH_WARNING, the same warning text, one chat warning, no entry; the existing `test_p54_*` tests pass unchanged | FR-5 | green, stays green |
| AC-17 | (a) an item with a not-run check and a latest real-run receipt that passed. (b) AC-1's run with a planned real run that has not run and nothing else open | (a) the gate runs. (b) `_identity_audit({})` | (a) the row is a not-run row; the receipt does not make it pass. (b) no `real_run` receipt is written; the outcome starts "Done with open items:" and names the real run as not run and the item as could not be checked | FR-6 | (a) green in substance, the note and entry red; (b) red |
| AC-18 | audits saved by AC-1, AC-7 and AC-14; and one audit with a failing row and no `not_run` key | `check_record("audits.json", saved)`; the limit message for the last | all valid; the row without an entry reads "(built but failing)" | FR-27 | the entry red; the rest green |
| AC-19 | AC-2's run saved, then restored into a new run object from its files (the `restore` helper `test_run_blockers.py` imports) | the limit message is built again; `failure_signature` | the same list, header and signature | FR-28 | red |
| AC-20 | a document run with one not-run row and one failing row | `check_summary(last, "the PRD")` | the failing item follows "Still failing:", the not-run item follows "Could not be checked:" | FR-14 | red |
| AC-21 | AC-1's audit, AC-14's audit, and a page audit with an unavailable render check | `workable(audit)` and `fnodes.registry.workable_problems(audit)` | the same lines; the item's line is `done-when item <n>: <text> (could not be checked: ...)`; the condition's line is `necessary condition <id> not met: <text> (could not be checked: ...)` | NFR-5, FR-22 | red (the line's form) |
| AC-22 | the existing tests of `tests/engine/test_run_blockers.py`, `tests/engine/test_engine_patches.py`, `tests/engine/test_engine_fn_registry.py`, `tests/orchestrator/test_step_words.py` | they run | all pass with no edit (plan.md lists each candidate and why it stays green); any that does not is reported, not edited | FR-4, FR-26 | green |
| AC-23 | the prompt and golden tests | they run before and after, with no golden file changed | the same failing names and error text both times | NFR-1 | as the baseline |
| AC-24 | the changed tree | `tests/test_diagram_decisions.py`, `tests/test_ownership.py`, `tests/engine/test_engine_vendor.py`, `tests/library/test_lib_records.py` | the first two pass; the vendor file has the same failing names as its baseline, and its id-list test and mark test pass; the library test passes | NFR-2, NFR-3, NFR-6, FR-27 | red until the records are added |
| AC-25 | the new test file and the diff | read | the offline rules of NFR-7 hold; no file under `sutra_app/ui/` or `sutra_app/library/` is in the diff | NFR-7, NFR-8 | - |
| AC-27 | a made-up plan that is not ready; `j2_runenv.install` replaced by a made-up failed install (exit 1) that prints, in turn, what a real pip (24.0) printed for: a version that does not exist, a package name that does not exist, a version conflict (ResolutionImpossible), no network (retry lines, then "No matching distribution"), an unknown failure. The five texts are fixed strings in the test file, captured once with `pip install --dry-run` outside the repo | `run._env_install(w, folder)`, then Audit's turn, the limit message and Adaptation's turn | with a marker: the receipt has `bad_pin: true`; the entry is `{"cause": "env_bad_pin"}`; the list says "(check could not run because its requirements.txt names a package or version that does not exist or cannot be installed with the others)"; the row is in OPEN AUDIT FINDINGS. The first three are the "with a marker" case. No network and the unknown failure: no `bad_pin` key; the entry is `{"cause": "env_install_failed", "exit": 1}`; not in OPEN AUDIT FINDINGS. No real pip, no network: `plan` and `install` are both replaced on the engine module | FR-29 | red |
| AC-28 | AC-6's run with memory on and the playbook file in the temp folder | `_identity_audit({})` | no playbook is saved (`playbook_saved` is None, the file is not written), no model call | FR-30 | red |
| AC-29 | AC-6's run with `J2_MILESTONE_EMAILS=1`, `J2_SEND_MODE=mock`, a test address | `_identity_audit({})` | one `deed-send-record` receipt, sent to the mock recorder; its subject ends "with open items" and its body holds "Done with open items" | FR-31 | red |
| AC-26 | AC-1's run made a run of two stages, the folder stage first, the step to the next stage stubbed | `_identity_audit({})` | the stage's system line says it has open items and names the item with its status, not "is workable: every check passes"; the stage's archived `blocked` lines hold the item's line | FR-22 | red |

## Constraints

- `j2.py` is vendored. Every change is a numbered patch in `scripts/vendor_j2.py`, the same text in `j2.py`, and a row in `sutra_app/engine/VENDORED.md` (D13, `sutra_app/engine/VENDORED.md` "Copied into ..."). The decision goes into `docs/DECISIONS.md` and `docs/diagram/decisions.json` (AGENTS.md "Decisions are recorded").
- No edit of the vendor script may split an earlier edit's text (`scripts/vendor_j2.py` `apply_edits`). Six earlier patches hold lines this change needs (P28, P29, P30, P42, P46, P55): those lines are amended in place in the earlier patch's own text, and the rest are P???'s own edits (architecture.md "Components").
- The numbers are written `D???` and `P???` in `docs/ai` and in commit messages. The files code reads cannot hold a question mark (`_pnum` in `scripts/vendor_j2.py` does `int(patch[1:])`; `tests/engine/test_engine_vendor.py` matches `P\d+`; `tests/test_diagram_decisions.py` needs digits), so they carry the working numbers D477 and P59. Highest on origin/main: D475 and P57. PR #244 (`origin/fix/audit-input-cut`, D476 and P58, not merged) comes first. A renumber step only if the lead says a number was taken.
- PR #244 changes the same six files (`scripts/vendor_j2.py`, `j2.py`, `VENDORED.md`, `docs/DECISIONS.md`, `docs/diagram/decisions.json`, `tests/engine/test_engine_vendor.py`). Its two hunks in `j2.py` start at lines 12172 and 14767 (`git diff ff2ff094...origin/fix/audit-input-cut`); neither is in a function this task changes. The conflicts are the patch tables, the decision files and the vendor test's range line. Stage 4 starts from a tree that holds #244, so no line number of this spec is the only way to find a place: plan.md names anchor text.
- No keyword rule: code reads fields (D433; D470 "Rejected"). One exception, by the owner's condition 3: `_env_install` reads the installer's output for the two markers of `PIP_NO_SUCH_PIN`, once, and stores a field.
- `runenv.py` is compared with `prototypes/j2/j2_runenv.py`, and each difference must be marked and allowed by a test (D474). This spec needs no change to it: FR-1 reads fields the plan and the receipt hold, and FR-29's marker test is in `_env_install` (`j2.py`), where `install`'s result is in hand.
- The page's rule for the closing line (C-13) and the orchestrator's rule for an open line (C-25).
- `tests/engine/legacy/j2_flow_test.py` is pinned by its sha256 (`tests/engine/legacy/EXPECTED.json`, `tests/engine/test_engine_legacy.py:83-85`): it is not edited.
- Scope is `sutra-pro/` only.

## Assumptions

- A-1. "Machine" covers everything that is not shown to be the build's: the computer, the form's settings and code's own faults. The Requester's words say "on this computer" only in the closing line and in the reasons that are about the computer.
- A-2. The reason the Requester reads is a fixed short sentence per cause (for `env_install_failed` with the exit code). The full evidence (pip's line, the OS error) stays in the row's note and the event, where it is today.
- A-3. A cause code is stored, not the class: the class and the sentence are looked up, so a wording change needs no change to saved files.
- A-4. The unavailable render check's own `workable()` line (C-5) counts as machine-caused in FR-6, FR-19 and FR-21. It needs no entry: `mechanical.available` is the field code wrote. Known limit: for a website it changes little, because the page conditions N2 and N3 are also unmet when the render check is not available, with no cause on record, so they still go to Adaptation (Q-10). It takes effect for outputs whose conditions are warnings.
- A-5. A build-class row keeps holding back a planned real run, as any row that does not pass does today.

## Known limits (accepted by the owner, 2026-12-02)

- A sandbox that cannot start (Q-9). Since D462 the sandbox command is never empty: a stand-in prints why and exits 1, so the rerun "ran and failed" and the item reads "built but failing". It can be fixed only with a clear signal (the sandbox wrapper's own exit code, or an error prefix it writes), never by guessing from exit 1. The cause code `could_not_start` exists to carry it. Ticket: `ticket-sandbox-cannot-start.md`.
- An index that answers with an HTTP error reads as a bad pin (review R1-3). On pip 26.2.2 an index answering 403 or 503 prints exactly "Could not find a version that satisfies the requirement X (from versions: none)" and "No matching distribution found for X", the same as a misspelled package name, with no warning line. The text alone cannot tell them apart, so the item is `env_bad_pin` (build) and Adaptation is asked to fix a pin that is fine. The same-failure-twice question stops it after two rounds. Ticket: `ticket-index-refused-reads-as-bad-pin.md`.
- The page conditions N2 and N3 without a browser (Q-10) go to Adaptation as NOT_MET. They should carry `no_browser`. Ticket: `ticket-page-conditions-no-browser.md`.
- Two rules reach an audit saved before this change (condition 6, accepted): two empty signatures are no longer "the same failure" (a fix), and an unavailable render check's own line counts as machine.
- `bad_pin` rests on pip's wording. A pip that words these two errors differently gives `env_install_failed` (machine), which is today's behaviour for every failed install.

## Open questions

| # | question | who | default (the design follows it) |
|---|---|---|---|
| Q-1 to Q-7 | answered by the owner on 2026-12-02 (table above) | - | - |
| Q-8 | Are D477 and P59 free at push time? | the lead, after `git fetch` | They are the working numbers. A renumber step only if the lead says one was taken |
| Q-9 (accepted by the owner, 2026-12-02: the default, a known limit and a ticket) | Since D462 the app's sandbox command is never empty: when the bundled sandbox cannot start, a stand-in command prints why and exits 1 (`llm.py:203-222`). The rerun then "ran and failed" (`j2.py:1158-1159`), so producer 2 of the table is not reached in the app, and the Requester still reads "built but failing" for a sandbox that cannot start. Should that case count as "did not run" (machine)? | owner | No, not in this patch. It changes `sandbox_rerun` for the builder path too and D462's fail-closed step. The known limit goes into D???'s text. Covering it later: one function in `llm.py` that gives the bundle's problem, and one more condition at `j2.py:1133` |
| Q-10 (accepted by the owner, 2026-12-02: the default, a known limit and a ticket) | On a computer without a browser the page conditions N2 and N3 are unmet with "could not run" and no cause (`j2.py:2385-2398`; `sutra_app/engine/conditions/website.json:6-7`). They still go to Adaptation as NOT_MET, so a website there still loops, whatever A-4 does for the render check's own line. Should they be machine-class too? | owner | No, not in this patch: decision 4 names the folder condition only, and it would change the flow of every page run without a browser. Covering it later: one more entry per such condition, written where the page's audit is made |

## Where the decisions or the brief meet the code

| # | point | evidence |
|---|---|---|
| 1 | "A test that crashes on import" is `pass: False` today, not "did not run" (Q-6, kept) | `j2.py:1158-1159` |
| 2 | Leaving rows out of `failure_signature` is not enough: two audits with nothing else open have equal, empty signatures, and the repeat question still opens. FR-16 adds the missing rule | `j2.py:8165-8166` |
| 3 | Sending a machine-only ending through `_goal_done` as it is would write "Done: ..." when no real run was done and no builder's item is open, and would start a planned real run. FR-6 and FR-22 fix both | `j2.py:7878`, `:7892-7905` |
| 4 | "No browser" is already said outside the rows, by `workable()`'s own line, and that line reaches Adaptation. FR-19, FR-21 and A-4 cover it. The page conditions N2 and N3 say it a third time and are not covered (Q-10) | `j2.py:3651-3652`, `:8113`, `:8260-8262`, `:2385-2398` |
| 5 | The brief's golden example (a render check with no browser) cannot happen in the goldens: both recorders stub the render check as available | `scripts/record_engine_golden.py:162-169`, `scripts/record_fn_golden.py:87-92` |
| 6 | "No longer maps to not met" cannot be a third value of `met`: the library's `met` is a bool. The condition stays `met: False` and its cause is in `mechanical` (FR-25) | `evaluation.py:139` |
| 7 | A failed install and an install never tried read the same at the rerun; the receipt file tells them apart, the sentence does not | `j2.py:764-769`, `:1141-1142`, `:6730-6733` |
| 8 | D433's own text says a check that "did not run" is turned into BLOCKED_BY_EVIDENCE. The verdict stays; the new decision amends the rest | `docs/DECISIONS.md:3054` |
| 9 | Scenario S-1 as the owner wrote it ("no sandbox command is set") is not reachable in the app since D462: the command is never empty. What a computer without a working sandbox really gives is an exit code 1 from the stand-in command, a real failure (Q-9) | `llm.py:210-222`, `j2.py:1131-1134`, `:1152-1159` |
| 10 | Decision 1 asks for "its own entry in `GAP_KINDS` and `STILL`". Both tables match a whole status or its ending, and these statuses end in a free reason, so the two kinds are matched by their code-written start, beside `REJECTED` (FR-10, FR-12) | `j2.py:2612-2630` |
| 11 | The folder's `mechanical` is made in Audit's turn after the conditions are checked, not by `_audit_doc`. The condition's cause therefore waits on the run object until Audit's turn builds the audit. `_audit_doc` keeps its two arguments, which the test helper `audit_passes` relies on | `j2.py:14519-14520`, `:14726`; `tests/engine/test_run_blockers.py:1280` |
| 12 | With Q-2 and condition 3, the build class has two causes, `env_bad_lines` and `env_bad_pin`. Everything written for the build class (its label, "Leave out", its place in the signature and in Adaptation's findings) serves these two codes | producer table |

## Not verified

- No test, gate or `vendor_j2.py` run was made. Every "red" and "green" above is expected from reading.
- Whether any golden scenario meets a not-run result in an audit before its last. Stage 4 settles it with the before and after runs (plan.md T0, T3).
- Whether `prd` and `design_docs` pass at ff2ff094. D470 recorded them as red before its change (`docs/DECISIONS.md:3366`). The before run shows it.
- The legacy flow test's own goldens (`DOC_RUN_GOLDEN` in `tests/engine/legacy/`) were not read.
- `doc_check`, `tests/engine/legacy_chain.py` and the template-library path were not read line by line.
- That no existing test pins today's flow for a page audit whose render check is not available and that has nothing else open (A-4). The callers of `_identity_audit` in `tests/engine/test_engine_patches.py`, `tests/engine/test_run_blockers.py`, `tests/engine/legacy/j2_flow_test.py:5254-5349` and `tests/engine/legacy/change_test.py:1120` were read: all use a folder or document audit, or a page audit that is workable. Not every full mock run of the legacy scripts was traced.
- That no existing test pins the repeat question for two audits whose signatures are both empty (FR-16).
- A neighbouring fact, not part of this task: `_folder_condition` already writes a key the library's `ConditionResult` does not declare (`from_charter`, `j2.py:14676`, `:14687`; `evaluation.py:131-142`). Whether `check_record` rejects such a file was not run.
- The run evidence was not re-read; it is quoted from stage 1's earlier analysis.

## Change log

- 2026-12-02: first draft, on the owner's six decisions and stage 1's impact.md at ff2ff094.
- 2026-12-02 solution-architect: Status set to Refined; the owner's answers to Q-1 to Q-7 added as a table of their own and applied.
- 2026-12-02 solution-architect: Q-1. The carrier is the audit's open `mechanical` object, key `not_run`, a map from the row's or condition's id to `{"cause", "exit"}`. The section "Where 'did not run' is stored" is rewritten (shape, who writes it, what an old audit means); the option table A, B, C is removed. The folder condition can use it (its entry waits on the run object during Audit's turn), so the library change is removed: NFR-4 removed, NFR-8 widened to `sutra_app/library/`, the library tests taken out of AC-24, AC-18 rewritten, the "Audit" row taken out of "Prompts and D249" (no key reaches Audit's prompt), a non-goal added.
- 2026-12-02 solution-architect: Q-2. Producer 1c (`env_install_failed`) is machine class with the reason "install failed (exit N)"; the entry keeps the exit code. Build class is left to 1a (`env_bad_lines`). S-2 rewritten, S-2b added, AC-7 and AC-8 rewritten, the note on 1c rewritten.
- 2026-12-02 solution-architect: Q-3. FR-15 now keeps build-class rows and conditions in `failure_signature` under their cause code and leaves out machine-class ones only; FR-16 kept and said in both directions; the fourth goal reworded; decision 1 marked as amended; AC-4 has a build case that opens the question.
- 2026-12-02 solution-architect: Q-4 to Q-7 recorded as answered with the draft's defaults; Q-5 written into FR-6 as a requirement (no real run starts while something could not be checked), because `_goal_done` starts a planned real run whatever the audit says (`j2.py:7878`); AC-17 (b) added.
- 2026-12-02 solution-architect: FR-1 tightened. Producers 6 and 7 get their cause at one site, where `_run_item_check` takes `run_check`'s result; `run_check` and `j2_check.py` do not change (fewer files, the same result). FR-2 also covers an unknown saved cause code.
- 2026-12-02 solution-architect: FR-8 tightened to say the full order of statuses: "built, not checked yet" and "not built" first, then the not-run status, then the rest. Reason: the gate item of a page is covered by no workflow and would read "not proposed" (`j2.py:7825`).
- 2026-12-02 solution-architect: FR-22 and FR-24 merged into FR-22: both are the line `workable()` gives. The condition's line keeps its head "necessary condition <id> not met:", because the orchestrator's rewriting of open lines matches that head (C-25, `sutra_app/orchestrator/stopwords.py:63`). A sentence on runs of several stages added (`j2.py:6043-6058`, `:7880-7884`), with AC-26, so that no such run ends "Done:".
- 2026-12-02 solution-architect: FR-21 says how blocked and accepted items are set aside (as C-14 does) and that the ending is C-14's. FR-18 says what a build-class condition's note is (the rerun's sentence, unchanged).
- 2026-12-02 solution-architect: C-15 extended, C-18 and C-19 corrected, C-23 to C-25 added (what `mechanical` is today, every reader of it, the orchestrator's rule), with evidence.
- 2026-12-02 solution-architect: the acceptance tests make their audits through Audit's own turn, because the helper `audited` throws the gate's `mechanical` away. AC-12 gained `could_not_start` and tap targets, and reaches `no_sandbox_command` by patching the sandbox command to an empty string (it is never empty in the app, Q-9). AC-13 gained the unknown saved code. AC-21 is now red (the line's form changes). AC-22 names the files and says nothing is edited. NFR-7 forbids a real install and a real interpreter probe.
- 2026-12-02 solution-architect: two new open questions for the owner, each with a default the design follows: Q-9 (the sandbox's refusal command, found at `llm.py:203-222`: scenario S-1 is not reachable in the app as written) and Q-10 (the page conditions N2 and N3 without a browser, which limit A-4). Neither blocks the design. Rows 9 to 12 added to "Where the decisions or the brief meet the code". A-4 carries its known limit; A-5 narrowed to build-class rows.
- 2026-12-02 solution-architect: Constraints. The working numbers D477 and P59 for the files code reads; the rule that six earlier patches are amended in place; the pinned legacy script. "Not verified" updated: the items the code answered are removed (readers of audits.json, the schema version, the follow-up copy of receipts), two new ones added.
- 2026-12-02 developer, the owner's conditions on the approved plan: a table of the nine conditions; producer row 1c-pin and the cause code `env_bad_pin` (build), scenario S-2c, FR-29, AC-27 (condition 3: the one rule that reads the installer's output, for two fixed markers, kept as `bad_pin` on the receipt); FR-30 and AC-28 (no playbook), FR-31 and AC-29 (the milestone email says "Done with open items") (condition 2); Q-9 and Q-10 marked accepted, a "Known limits" section and two tickets (conditions 4, 5); the two old-audit changes recorded as accepted (condition 6). FR-1's order, the Constraints and point 12 follow. Counts now: 30 FR (FR-1 to FR-31 with FR-24 merged), 7 NFR (NFR-4 removed), 29 AC.
- 2026-12-02 developer, C4 (the owner's check of pip 26.2.2): FR-29 gains the network rule (`PIP_NETWORK`; a network sign makes a failed install the machine's even with "No matching distribution"); `env_bad_pin`'s reason is now "its requirements.txt names a package or version that does not exist or cannot be installed with the others" (S-2c, row 1c-pin, AC-27); AC-27 has five cases with real pip text. Counts unchanged: 30 FR, 7 NFR, 29 AC. FR-21's condition restated in the decision record: at least one item is open and every open item is machine-class, with accepted and blocked items set aside first.
- 2026-12-02 developer, review round 1: `env_bad_pin`'s reason is again "its requirements.txt names a package or version that does not exist or cannot be installed with the others" (R1-2: a version conflict names pins that exist); `_unchecked()` sets blocked items aside, so an item both blocked and unchecked never holds a real run back (R1-1, FR-6 and FR-21 read with D433); the ending's message names a blocked item too (R1-6); a known limit for an index that answers 403 or 503 (R1-3). Counts unchanged.
