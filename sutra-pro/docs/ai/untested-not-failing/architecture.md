# Architecture: a check that did not run is not a failed build
Task: untested-not-failing (bug B3) | Spec: spec.md (Refined) | Base read: origin/main ff2ff094 | Decision: D??? (working number D477) | Patch: P??? (working number P59)

Line numbers are of ff2ff094 and are for reading only: PR #244 shifts them, so plan.md finds every place by anchor text. Paths are under `sutra-pro/`. `j2.py` is `sutra_app/engine/j2.py`; `vendor` is `scripts/vendor_j2.py`. Nothing was run in this stage.

## Context

How a check that did not run travels today, for a folder whose test cannot be rerun:

| step | what happens | evidence |
|---|---|---|
| 1 | `sandbox_rerun` returns `pass: None` with a sentence and no cause | j2.py:1133-1134, :1141-1142, :1164-1166 |
| 2 | `_run_item_check` passes on `pass` and `evidence` only | j2.py:12542-12543 |
| 3 | The gate's last branch writes one row for `None` and `False`: BLOCKED_BY_EVIDENCE, "Code ran this item's check" | j2.py:12584-12589 |
| 4 | Audit's turn stores the row and `mechanical` (`{}` for a folder, the render check's record for a page). The gate was given that same object | j2.py:14518-14530 |
| 5 | Every reader sees a failed row: `workable`, `failure_signature`, `_item_status`, Adaptation's findings, `_learn`, `check_summary` | spec C-5 to C-17 |
| 6 | The folder condition "test-passed" does the same one level up: `met = rr["pass"] is True` | j2.py:14688-14690 |

Three facts shape the design:

1. `mechanical` is an open JSON object in the library (`sutra_app/library/evaluation.py:173`), it is made new for every audit, and the gate already holds it. Every reader of it asks for named keys (spec C-24).
2. The vendor script lets no edit split an earlier edit's text (`vendor` `apply_edits`: every earlier `new` must still be there, whole, after all edits). The gate and the runner are inside P30's text (rewritten in place by P54), `failure_signature` inside P28's, the repeat test inside P29's, the rerun's environment line inside P42's, `_real_run_next` inside P46's, the stage lines inside P55's.
3. `_goal_done` is the one ending. It starts a planned real run whatever the audit says, and it writes "Done with open items" only for reasons it knows (j2.py:7878, :7892-7905).

## Approach

Write the cause once, where the result is made, into `mechanical["not_run"][<row or condition id>]`, and read it everywhere through one helper, `not_run(audit, x)`, which gives the cause code, the class and the status sentence from one table, or nothing.

The labels, the lines of `workable()`, the repeat signature, Adaptation's findings, the lesson and the ending each ask that helper one question. A run whose open lines are all machine-class ends through the existing ending, with one guard that keeps a real run from starting and one that keeps the outcome from reading "Done:".

What is not built, and why:

| left out | why |
|---|---|
| A library field | The owner's answer to Q-1. `mechanical` carries it; the folder condition's entry waits on the run object for the length of Audit's turn |
| A change to `run_check`, `j2_check.py`, `runenv.py`, any prompt text, any file under `sutra_app/ui/` | Not needed: the cause of a browser check is set where `_run_item_check` takes `run_check`'s result; the environment's cause is read from fields the plan and the receipt hold |
| A second code path for the ending | `_goal_done` is reused with two small guards |
| A stored class or a stored sentence | Looked up from the cause code (spec A-3) |
| The sandbox's refusal command and the page conditions N2, N3 | Spec Q-9 and Q-10: not in this patch unless the owner says so |

## What was removed or merged from the spec

| spec item | what happened | why |
|---|---|---|
| NFR-4, option A, the library tests, the schema export | removed | Q-1: no library change is needed |
| The "Audit" row of "Prompts and D249" | removed | no key reaches Audit's prompt: the page prompt prints `mechanical` before the gate, the folder prompt never prints it |
| FR-24 | merged into FR-22 | both are the line `workable()` gives; one edit serves every ending |
| Producers 6 and 7 as sites of their own | merged into one site | every `pass: None` that `run_check` returns for a tap-targets or behaviour-steps check is a browser that did not run; one line in `_run_item_check` names it, so `run_check` and `j2_check.py` stay untouched |
| A cause on the condition row (`ConditionResult`) | replaced | the entry goes into `mechanical.not_run` under the condition's id |
| "Its own entry in `GAP_KINDS` and `STILL`" (decision 1) | done beside `REJECTED` instead | both tables match a whole status or its ending; these statuses end in a free reason (spec, point 10) |
| Scattered tests of "is this row not-run, which class, which words" | one helper and one table | `not_run(audit, x)` and `NOT_RUN`; `unchecked(audit, x)` is the one-line "machine class?" on top |
| Separate handling of the machine-only ending, of "Finish as it is" and of a chain's ending | one line format in `workable()` plus one run method `_unchecked()` | the endings already list `workable()`'s lines |

Kept although small in effect, because the owner approved them: FR-12 (`still()`), FR-14 (`check_summary`, reachable only through `check_error` on a document), A-4 (the render check's own line; see spec Q-10 for its limit).

## Alternatives considered

| option | why rejected |
|---|---|
| A transient key on the condition (`c["not_run"]`), moved into `mechanical` by Audit's turn | The key would be saved in conditions.json and printed in Audit's folder prompt before it is moved: a prompt change and an undeclared key on a closed record |
| Passing `mechanical` down through `_audit_doc` and `_conditions` to the folder condition | `_audit_doc` would need a third argument; the test helper `audit_passes` replaces it with a two-argument function (`tests/engine/test_run_blockers.py:1280`), and P58 of PR #244 edits `_audit_doc` |
| Keys by item text or item number | A condition has no item number, and an item text can be 600 characters; ids are short, unique in an audit and already on both rows and conditions |
| Deciding the cause at the gate from the check's type | A runner exception on a render check would read "no browser". The site that returns the result knows why |
| Reading the environment's cause from the run's memory (`env_why`) | Lost at a restart; holds a sentence, not the exit code |
| Treating machine-class items as "blocked" items (`_blocked_items`), to reuse C-14 whole | A blocked item does not hold back a real run (D433), which Q-5 forbids here; conditions are not items; the chat line would say "blocked" |
| A flag in Identity's reply (`r["unchecked"]`) to steer `_goal_done` | The audit already says it; `_unchecked()` reads it, so every caller of `_goal_done` is covered, not one |
| Three vendoring rounds (carrier, labels, flow) | Each round is a derivation, a hand copy and two proofs. Two rounds keep each commit near 200 hand-written lines |

## Components

New and changed, by file. "Own" is a new P??? edit; "in place" is a change inside an earlier patch's own text in `vendor` (the earlier patch's note gains "amended in D??? (P???)").

`sutra_app/engine/j2.py` and, with the same text, `scripts/vendor_j2.py`:

| # | place (anchor) | change | kind | serves |
|---|---|---|---|---|
| 1 | before `def workable(audit):` | `NOT_RUN` (cause code to class and reason), the two status starts, `not_run(audit, x)`, `unchecked(audit, x)` | own | all |
| 2 | `workable` | signature `workable(audit, machine=True)`; a not-run row's line is `done-when item <n>: <text> (<status>)`; a not-run condition's line keeps its head and carries `(<status>)` in place of the evidence; with `machine=False` machine-class rows and conditions and the unavailable render check's line are left out | own (4 places, none inside P29's or P46's lines there) | FR-19, FR-21, FR-22, NFR-5 |
| 3 | `check_summary`, the `unmet` lines | not-run rows after "Could not be checked:" | own | FR-14 |
| 4 | `still`, `gap_kind` | the two kinds by their start, beside `REJECTED` | own | FR-10, FR-12 |
| 5 | `gap_list`, after the existing closing line | the second closing line | own | FR-11 |
| 6 | `_item_status`, after the `waiting` line | the not-run status unless funded work is waiting | own | FR-8 |
| 7 | `_gap_rows` | no "Leave out" for a machine-class item; a not-run condition's status in place of "failing" | own (2 places) | FR-13, FR-25 |
| 8 | `sandbox_rerun`, the empty-command return and the OSError return | each result names its cause | own (2 places) | FR-1 |
| 9 | `sandbox_rerun`, the environment return | the result names its cause | in place, P42 | FR-1 |
| 10 | `_run_item_check` | four results name their cause: no render check, no test runner, the rerun's own cause refined by `_rerun_cause`, a browser check `run_check` could not run | in place, P30 | FR-1 |
| 11 | `_item_check_gate`, last branch | "Code could not run" for a `None` result; the entry written into `mech` | in place, P30 | FR-2, FR-3, FR-4, FR-5 |
| 12 | before `def _folder_condition(self, c):` | three run methods: `_rerun_cause`, `_not_run`, `_unchecked` | own | FR-1, FR-8, FR-21 |
| 13 | `_folder_condition`, the "test-passed" lines | a rerun that did not run leaves its entry on the run object (`cond_not_run`) | own | FR-25 |
| 14 | `_turn_audit`, before `self._flag_unpaid(results)` | the waiting condition entries move into `mech["not_run"]` | own | FR-25 |
| 15 | `failure_signature` | machine class left out; build class by cause code | in place, P28 | FR-15 |
| 16 | `_identity_audit`, the `same` line | not the same failure when the later signature is empty | in place, P29 | FR-16 |
| 17 | `_identity_audit`, before `rr = self._real_run_nums()` | the machine-only ending | own | FR-21 |
| 18 | `_identity_audit`, the hand-off's last lines | "Not workable yet" lists `workable(..., machine=False)` | own | FR-19 |
| 19 | `_turn_adaptation`, the `fails` lines | machine-class rows and conditions left out | own | FR-18 |
| 20 | `_learn`, the `fixed` line | not-run rows left out | own | FR-17 |
| 21 | `_real_run_next`, first lines | no real run while `_unchecked()` is not empty | in place, P46 | FR-6 |
| 22 | `_goal_done`, the outcome's `if` | "Done with open items" also when `_unchecked()` is not empty | in place, P30 | FR-22 |
| 23 | `_goal_done`, the stage line; `_next_stage`, the archived lines | both add `_unchecked()` to the open real runs | in place, P55 (2 places) | FR-22 |
| 24 | `_env_install`, the receipt line | a failed install whose output holds a marker of `PIP_NO_SUCH_PIN` and no sign of `PIP_NETWORK` (both defined with `NOT_RUN`, component 1) gets `bad_pin: true` in its receipt; `_rerun_cause` (12) reads the field | in place, P42 | FR-29 |
| 25 | `_goal_done`, the playbook's `if` | no playbook while `_unchecked()` is not empty | own | FR-30 |
| 26 | `_milestone`, after `built = j2_send.milestone(...)` | while `_unchecked()` is not empty the subject ends "with open items" and the body gains the line "Done with open items: <n> could not be checked on this computer." | own | FR-31 |

Which edit list, and why. All six earlier patches have their edits in `J2_EDITS`: the amendments are made there, inside the existing `new` strings, exactly as P54 amended P30's gate and P57 amended P42's `_env_install`. The `old` strings are not touched. The own edits go at the end of `OTHER_EDITS`, after the last edit there (P57's at ff2ff094, P58's once #244 is in): `apply_edits` runs a file's edits in list order, so they meet the fully patched text. Every own anchor was checked at ff2ff094: it occurs once in `j2.py` and nowhere in `vendor`, so it is J2's own text and splits no earlier edit. P57's edit ends with the line `def _real_run_pending(self):`, so nothing is put before that line.

Other files:

| file | change |
|---|---|
| `sutra_app/engine/fnodes/registry.py` | `workable_problems`: the same two line forms as `workable()` (it asks `j2.not_run`, with the import inside the function as `_legacy_output` has it). NFR-5 |
| `sutra_app/engine/VENDORED.md` | the script's own output: the P??? row, the amended notes of P28, P29, P30, P42, P46, P55, the shifted ranges, P??? in the `j2.py` row, the derived hash |
| `tests/engine/test_engine_vendor.py` | the id list and its docstring know P???; the mark `"P59": ("j2.py", "def not_run(")` |
| `tests/engine/test_untested_not_failing.py` | new: AC-1 to AC-21, AC-26 |
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | D??? |

Not changed: `run_check`, `j2_check.py`, `runenv.py`, `llm.py`, `rehydrate.py`, everything under `sutra_app/library/` and `sutra_app/ui/`, `_audit_doc`, `_conditions`, `_findings`, `_ship_outcome`, `_open_list`, `_identity_limit`, `GAP_KINDS`, `STILL`, every prompt's fixed text, every golden file, every existing test, `prototypes/j2`.

## Data model

No schema and no migration. One optional key inside an existing open object of audits.json:

| key | value |
|---|---|
| `mechanical.not_run` | an object, present only when a check of this audit did not run |
| its keys | a row's id (`F-<n>`) or a condition's id (`C2`) |
| its values | `{"cause": "<code>"}`, with `"exit": <int>` for `env_install_failed` only |

The cause table, in code as `NOT_RUN`:

| code | class | reason |
|---|---|---|
| `env_bad_lines` | build | its requirements.txt has lines that cannot be installed |
| `env_bad_pin` | build | its requirements.txt names a package or version that does not exist or cannot be installed with the others |
| `env_no_python` | machine | no Python was found on this computer to install its packages |
| `env_install_failed` | machine | install failed (exit N) |
| `env_install_stopped` | machine | the install of its packages did not finish |
| `env_not_installed` | machine | its packages are not installed |
| `no_sandbox_command` | machine | no sandbox command is set on this computer |
| `could_not_start` | machine | the test could not be started on this computer |
| `no_test_runner` | machine | this kind of output has no test runner |
| `no_browser` | machine | the browser check did not run on this computer |
| `check_error` | machine | code could not run the check |

Status: build class `check could not run because <reason>`; machine class `could not be checked: <reason>`. An unknown code reads as `check_error`.

An audit saved before this change has no key: `not_run` answers nothing for every row, so labels, lines and signature are today's. Two rules do reach an old audit, because they read fields it already has: the unavailable render check's line counts as machine-class (A-4), and two empty signatures are no longer "the same failure" (FR-16).

One optional key in an existing open record of receipts.jsonl (`env_install` rows are bounded open JSON, `sutra_app/library/records.py` `_p_receipt`): `bad_pin: true`, written only for a failed install whose output holds a marker of `PIP_NO_SUCH_PIN`. A receipt without the key is every receipt written before this change and every other install.

Not saved and not restored: `cond_not_run`, a run attribute that lives from the folder condition's check to the same Audit turn's audit entry.

## Interfaces

Signatures and behaviour only.

Module level (`j2.py`):

- `NOT_RUN: dict[str, tuple[str, str]]`: cause code to (class, reason). The reason of `env_install_failed` has a place for the exit code.
- `PIP_NO_SUCH_PIN = ("No matching distribution", "ResolutionImpossible")`: the two markers of pip's output that mean a pin does not exist or cannot be resolved. Read in one place, `_env_install`.
- `PIP_NETWORK = ("connection broken by", "Could not fetch URL", "ProxyError", "SSLError")`: the signs of a network problem in pip's output. Read in the same place; when one is there the install is never a bad pin (C4).
- `NOT_RUN_BUILD = "check could not run because "`, `NOT_RUN_MACHINE = "could not be checked: "`: the two status starts, used to make a status and to recognise one (`gap_kind`, `still`, `_gap_rows`).
- `not_run(audit, x) -> dict | None`: for a row or condition `x` of `audit`, `{"cause", "class", "status"}` when `audit["mechanical"]["not_run"]` holds an entry (an object) under `x["id"]` and `x` neither passes (`pass`) nor is met (`met`); else None. A cause that is not in `NOT_RUN` is read as `check_error`. Never raises on an audit without `mechanical` or without the key.
- `unchecked(audit, x) -> bool`: `not_run` says machine class.
- `workable(audit, machine=True) -> list[str]`: as today with the two new line forms; `machine=False` leaves out what `unchecked` is true for and the unavailable render check's line. The early returns (no audit, version 0) are unchanged.
- `failure_signature(audit) -> list[str]`: unchanged for rows and conditions without a cause; nothing for `unchecked` ones; `<criterion>|<cause>` and `<id>|<cause>` for build-class ones.
- `check_summary(audit, what)`, `still(status)`, `gap_kind(g)`, `gap_list(gaps, title)`: unchanged signatures.
- `sandbox_rerun(folder, runner, target, timeout)`: unchanged signature. Its three `pass: None` results gain `"not_run"`: `"no_sandbox_command"`, `"env_not_installed"`, `"could_not_start"`. No other caller reads the new key (the builder path copies `exit`, `pass` and `evidence` by name, j2.py:14294-14295).

`J2Run`:

- `_run_item_check(text, chk, built, mech) -> dict`: unchanged signature. A `pass: None` result may carry `"not_run"`, an entry `{"cause"[, "exit"]}`.
- `_item_check_gate(results, built, mech) -> None`: unchanged signature. For a `None` result in its last branch it writes `mech["not_run"][row["id"]]` (the result's entry, or `{"cause": "check_error"}`) and the note "Code could not run this item's check ...". `mech` must be the object the audit keeps.
- `_rerun_cause(self, rr, folder) -> dict` (new): the entry for a rerun result with `pass: None`. `rr["not_run"]` when it is not `env_not_installed`; without one, `check_error`. For `env_not_installed`, from `j2_runenv.plan(folder)` and the latest `env_install` row of receipts.jsonl whose `requirements_sha256` is the plan's `hash`: `env_bad_lines`, else `env_no_python`, else `env_bad_pin` (the row's `bad_pin`), else `env_install_failed` with `exit`, else `env_install_stopped`, else `env_not_installed`. Reads receipts.jsonl only in that case; a missing file means no row.
- `_not_run(self, text) -> dict | None` (new): `not_run` for the latest audit's row whose `criterion` is `text`, else for its condition whose `text` is `text`; None without an audit.
- `_unchecked(self) -> list[str]` (new): the lines of `workable(latest audit)` that `workable(latest audit, machine=False)` does not have; `[]` without an audit.
- `_folder_condition(self, c)`: unchanged signature and return. For "test-passed" with `rr["pass"] is None` it keeps `{c["id"]: self._rerun_cause(rr, folder)}` in the run attribute `cond_not_run` (created on first use; `__init__` is not edited).
- `_turn_audit(h)`: takes `cond_not_run` off the run object (so it is empty afterwards) and, when it held anything, merges it into `mech["not_run"]` before the audit entry is built.
- `_env_install(w, cwd)`: unchanged signature and return. The receipt of a failed install gains `bad_pin: true` when `stdout` or `stderr` of `runenv.install`'s result holds a marker. `runenv.py` is not changed.
- `_milestone(r)`: unchanged signature. The built email is marked as above while `_unchecked()` is not empty.
- `_item_status`, `_gap_rows`, `_identity_audit`, `_turn_adaptation`, `_learn`, `_real_run_next`, `_goal_done`, `_next_stage`: unchanged signatures.

Callers of the changed functions, and why each is safe:

| function | callers | why safe |
|---|---|---|
| `workable` | 14 call sites in `j2.py` (among them `ended_workable`, `_ship_outcome`, `_goal_done`, `_identity_limit`, `_identity_audit`, `_turn_audit`, and four that put its lines into the run's state and summary), none with a second argument; tests | the default gives every line, as today; only the text of a not-run line changes, and only when the audit has an entry |
| `failure_signature` | `_identity_audit` only (j2.py:8166) | same value for an audit without entries |
| `sandbox_rerun` | `_run_item_check`, the builder's `one_check`, `_folder_condition` | one more key on a `None` result; the builder path does not copy it |
| `_item_check_gate` | `_turn_audit`; tests, with a `mech` of their own | tests that pass a throw-away `{}` (`audited`, `doc_run`, `page_row`) keep rows that read as failures, as today; only the note's first words differ for a `None` result, and no test pins them for such a result |
| `_real_run_next` | `_identity_audit` (only when nothing is held), `_goal_done` | the new guard is false whenever the latest audit has nothing unchecked |
| `_goal_done` | `_identity_audit` (3 places), `_real_run_next`, the milestone answer | the new clause is false whenever the latest audit has nothing unchecked |
| `workable_problems` | `fnodes/registry.py:343`, `tests/engine/test_engine_fn_registry.py:451-461` | same lines as `workable()` for every audit |

## Sequence diagrams

Audit's turn for a folder whose test cannot be rerun:

```mermaid
sequenceDiagram
    participant T as _turn_audit
    participant D as _audit_doc / _conditions
    participant F as _folder_condition
    participant G as _item_check_gate
    participant R as _run_item_check
    participant S as sandbox_rerun
    participant A as audits.json
    T->>D: conditions, then Audit's reading
    D->>F: C2 test-passed
    F->>S: rerun
    S-->>F: pass None, not_run code
    F->>F: _rerun_cause, kept in cond_not_run
    D-->>T: reply, conditions (C2 not met, evidence unchanged)
    T->>G: rows Audit passed, mech {}
    G->>R: the test item's check
    R->>S: rerun
    S-->>R: pass None, not_run code
    R-->>G: pass None, entry from _rerun_cause
    G->>G: row BLOCKED_BY_EVIDENCE, "Code could not run", mech.not_run[F-2]
    T->>T: cond_not_run moved into mech.not_run[C2]
    T->>A: the audit, mechanical.not_run = {F-2, C2}
```

Identity's step after that audit:

```mermaid
sequenceDiagram
    participant I as _identity_audit
    participant W as workable
    participant E as _goal_done
    participant Ad as Adaptation
    I->>W: workable(last)
    W-->>I: fails (every line)
    I->>W: workable(last with accepted and blocked set aside, machine=False)
    W-->>I: real (what was measured)
    alt fails, no real line, no builder's item open
        I->>I: system line: could not be checked on this computer
        I->>E: end
        E->>E: no real run (_unchecked), stage line and archive name the items
        E-->>I: "Done with open items: ... (could not be checked: ...)"
    else a real or build-class line is left
        I->>I: repeat? equal signatures and the later one not empty
        I->>Ad: hand-off "Not workable yet: real"; findings without machine-class rows
    end
```

## Cross-cutting

| topic | note |
|---|---|
| Errors | `not_run` never raises on an odd `mechanical` (a missing key, an entry that is not an object, an unknown code). `_rerun_cause` treats a missing receipts.jsonl as "no row" and an unreadable line as not a row |
| Logging | The gate's `item_check` event is unchanged (it carries the evidence). The machine-only ending posts one system line. No new event type |
| Security | Nothing new is run. Fewer model calls in a machine-only ending |
| Performance | `not_run` is two dictionary reads. `_unchecked` calls `workable` twice on one audit, at endings only. `_rerun_cause` reads receipts.jsonl once per not-installed rerun |
| Config | None added |
| Backward compatibility | Old audits read as before (Data model). A file with the key is valid for the unchanged library. An older engine reading a new file ignores the key and shows the row as a failure, as it did |
| Prompts and goldens | No fixed text changes. Data inside four prompts changes only in a run where a check did not run, or a page's render check is not available (spec "Prompts and D249"). No golden scenario reaches either by reading; stage 4 proves it with a before and after run. Nothing is re-recorded |
| The page | No file under `sutra_app/ui/` changes. The new closing line starts with "Some parts", which the page already skips when it looks for the question |
| The orchestrator | Its rewriting of open lines keeps the status bracket at the end of an item's line and drops the head (`sutra_app/orchestrator/stopwords.py:63-77`). No reason holds a semicolon, an id or a word in capitals, which it would cut |
| Function nodes | `fnodes/registry.py:647-649` answers "no design problems measured" in place of "no render measurements" for a folder audit that holds the key. Both are passes of that check; the fn golden is a website and has no such audit |
| Vendoring | Six earlier patches are amended in place; their notes say so. The `j2.py` row of `VENDORED.md` carries the derived hash, as on main (`docs/ai/install-no-packages/implementation.md`, deviation 1) |

## Rollout and rollback

It ships with the next beta build and release like any engine change; no flag, no data change. Rollback: revert the commits, newest first. Audits already written with the key stay valid; the older code ignores it and shows such rows as failures again.

## Test strategy

| level | what | where |
|---|---|---|
| Component (new) | AC-1 to AC-21 and AC-26 on made-up folder, document and page runs: the real gate through Audit's own turn, the real labels, signature, findings and ending; the rerun and the environment plan are patched on the engine module | `tests/engine/test_untested_not_failing.py` |
| Guards (new, green before and after) | a test that exits 1, a timeout, an import crash, a condition whose rerun ran, a malformed target (AC-9 to AC-11, AC-15, AC-16) | the same file |
| Component (existing, unchanged) | the gate, real-run and limit tests | `tests/engine/test_run_blockers.py`, `tests/engine/test_engine_patches.py`, `tests/engine/test_install_no_packages.py` |
| Parity (existing, unchanged, plus AC-21) | `workable_problems` equals `workable` | `tests/engine/test_engine_fn_registry.py` |
| Records | the id list and mark know P???; D??? in both decision files; no personal identifier; the saved files are valid library records | `tests/engine/test_engine_vendor.py`, `tests/test_diagram_decisions.py`, `tests/test_ownership.py`, `tests/library/test_lib_records.py` |
| Goldens | the same result before and after, no golden file changed (AC-23) | `tests/engine/test_engine_prompts.py`, `tests/engine/test_engine_fn_golden.py` |
| Whole gate | `scripts/gate.sh`, run by the lead, compared by failing name and error text with a fresh baseline | plan.md, last step |

No browser, live or end-to-end test: the change has no page and no real model call.

## Traceability

| requirement | component (table "Components") | test |
|---|---|---|
| FR-1 | 8, 9, 10, 12 | AC-7, AC-8, AC-12 |
| FR-2 | 1, 11 | AC-13 |
| FR-3 | 11 | AC-1 |
| FR-4 | 11 | AC-9, AC-10, AC-11 |
| FR-5 | 11 (the lines before the last branch are not touched) | AC-16 |
| FR-6 | 21 | AC-17, AC-6 |
| FR-7 | 11, 14 (a new `mechanical` per audit, not changed) | AC-5 (the later audit has no entry) |
| FR-8 | 1, 6, 12 | AC-2, AC-7, AC-8 |
| FR-9 | 6 (the list line itself is not changed) | AC-2 |
| FR-10 | 4 | AC-2, AC-8 |
| FR-11 | 5 | AC-2 |
| FR-12 | 4 | AC-2, AC-8 |
| FR-13 | 7 | AC-2, AC-7, AC-8 |
| FR-14 | 3 | AC-20 |
| FR-15 | 15 | AC-4, AC-7, AC-14 |
| FR-16 | 16 | AC-4 |
| FR-17 | 20 | AC-5 |
| FR-18 | 19 | AC-3, AC-7, AC-8, AC-14 |
| FR-19 | 2, 18 | AC-3 |
| FR-20 | none (`_findings` is not changed) | AC-3 (the prompt still holds the row) |
| FR-21 | 2, 12, 17 | AC-6 |
| FR-22 (with FR-24) | 2, 22, 23 | AC-6, AC-17, AC-21, AC-26 |
| FR-23 | 15, 16 (nothing else changes for a build-class row) | AC-4 (b), AC-8 |
| FR-25 | 7, 12, 13, 14 | AC-14 |
| FR-26 | 13 (only the `None` case is touched) | AC-15 |
| FR-27 | data model | AC-18, AC-24 |
| FR-28 | data model (the key is in the saved file; `rehydrate.py` is not changed) | AC-19 |
| FR-29 | 1, 12, 24 | AC-27 |
| FR-30 | 25 | AC-28 |
| FR-31 | 26 | AC-29 |
| NFR-1 | no prompt text edit | AC-23 |
| NFR-2 | D??? in `DECISIONS.md` and `decisions.json` | AC-24 |
| NFR-3 | P??? in `vendor`, `j2.py`, `VENDORED.md` | AC-24; plan.md proofs |
| NFR-4 | removed | - |
| NFR-5 | `fnodes/registry.py` | AC-21 |
| NFR-6 | all changed files | AC-24 |
| NFR-7 | the new test file | AC-25 |
| NFR-8 | the diff | AC-25 |

## Decisions

- D-1 (recorded as D???). Decision: a check that did not run keeps its verdict and `pass: False`, and its cause is written by code into `mechanical.not_run` under the row's or condition's id; one helper and one table turn it into a class and a status. Machine-class rows and conditions are labelled "could not be checked", leave the repeat signature, Adaptation's findings and the lesson, and a run with nothing else open ends "Done with open items". Build-class ones are labelled "check could not run because", stay findings and count for the repeat question by cause code. Context: the gate merged "did not run" with "failed" (D433), and run R3 read 14 such rows as "built but failing". Consequences: amends D433; D249 applies in such a run; six earlier patches are amended in place.
- D-2. Decision: the key of the map is the row's or condition's id. Context: both have ids, unique in an audit and of two forms that cannot be equal. Consequences: a reader that has only an item's text finds the row first (`_not_run`).
- D-3. Decision: the folder condition's entry waits in a run attribute during Audit's turn. Context: the condition is checked before the audit's `mechanical` exists, and `_audit_doc` must keep its two arguments. Consequences: no key on the condition, in conditions.json or in a prompt; the attribute is emptied when it is read and is never saved.
- D-4. Decision: the environment's cause is refined by the run (`_rerun_cause`), not by `sandbox_rerun`. Context: only the run knows its receipts; the label needs the exit code. Consequences: `sandbox_rerun` stays a plain function with one more key.
- D-5. Decision: `workable()` carries the status in the line, and a keyword leaves the machine class out. Context: every ending and the hand-off list its lines; the orchestrator keeps a bracket at the end of an item's line. Consequences: `fnodes/registry.py` mirrors two line forms; `_unchecked()` is a difference of two calls, not a second list.
- D-6. Decision: no real run starts, and no outcome reads "Done:", while `_unchecked()` is not empty; both are decided from the audit, in `_real_run_next` and `_goal_done`. Context: Q-5; `_goal_done` starts a real run whatever the audit says. Consequences: P46's and P30's texts are amended by one clause each.
- D-7. Decision: two patch commits. Context: one would be about 300 hand-written lines over two mirrored files. Consequences: two derivations; after the first, labels are true and the flow is still today's; after the second, the flow follows.

- D-8 (the owner's condition 3). Decision: a failed install is classed once, in `_env_install`, from two fixed markers in pip's output, and the answer is a field of the receipt (`bad_pin`). Context: pip exits 1 for a pin that does not exist and for a network fault alike; the receipt already keeps the output's tails, and `runenv.install`'s result is in hand there. Consequences: P42's text is amended in place; `runenv.py` and its allowed differences from J2's file are untouched; this is the one place code reads output text, and it reads the installer's, never the brief's, a model's or a built file's. A new cause code, `env_bad_pin`, because the sentence of `env_bad_lines` would be untrue for a line that parses.
- D-9 (the owner's condition 2). Decision: the playbook and the email are guarded by the same question as the ending, `_unchecked()`. Context: a playbook is lessons from work nobody verified; the email is a report and may go out, said truly. Consequences: two own edits; the email line holds a count only, so no item text reaches an email.

## Risks

| risk | how likely | what limits it |
|---|---|---|
| An in-place amendment breaks a later edit whose anchor reads the amended text | low: P54 and P57 amended the same texts the same way | the derivation stops with exit 2 and names the anchor (plan.md C1, C2) |
| An existing test pins today's flow for a page audit with an unavailable render check and nothing else open (A-4), or the repeat question on two empty signatures (FR-16) | low by reading (spec "Not verified") | plan.md runs the three engine test files whole after each commit; a red test is reported, not edited |
| A test double returns one shared `mechanical` object for every audit, so an entry of one audit shows in the next | low: the engine makes it new each time; the suite's stub builds a new one per call (`tests/engine/test_engine_patches.py:44-49`) | none in code; a new test that needs two audits makes them through Audit's turn |
| The machine-only ending goes through `_goal_done`, which sends a milestone email and saves a playbook when those are switched on | certain when they are on | the owner's condition 2: no playbook while `_unchecked()` is not empty (component 25), and the email says "Done with open items" (component 26). C-14's blocked ending is not changed |
| pip words the two errors differently in a later version | low | the install then reads `env_install_failed` (machine), today's behaviour; the markers are one constant |
| The sandbox's refusal command still reads "built but failing"; a website without a browser still goes to Adaptation for N2 and N3 | certain | spec Q-9, Q-10; known limits in D??? |
| Merge with #244: the patch tables, the id list, `decisions.json` and the hash conflict | certain | plan.md "After a rebase" |
| The three "moderate" golden rows move | low | plan.md T0 and T3; a moved hash is reported, never re-recorded |

## Change log

- 2026-12-02 developer, the owner's conditions on the approved plan: components 24 to 26, the cause code `env_bad_pin`, the receipt key `bad_pin`, `PIP_NO_SUCH_PIN`, the interfaces of `_env_install` and `_milestone`, FR-29 to FR-31 in the traceability table, D-8 and D-9, and the risk row on the email and the playbook rewritten (it was a known limit; it is now built).
- 2026-12-02 developer, C4: `PIP_NETWORK` beside `PIP_NO_SUCH_PIN`; `_env_install` sets `bad_pin` only with a build marker and no network sign; `env_bad_pin`'s reason reworded.
- 2026-12-02 developer, review round 1: `_unchecked()` builds its two `workable()` lists with blocked items set aside (as `held` and `real` in `_identity_audit`); the ending's message joins `_open_items()` after the unchecked lines; `env_bad_pin`'s reason has "or cannot be installed with the others" again.
