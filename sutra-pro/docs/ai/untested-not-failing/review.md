# Review: a check that did not run is not a failed build
Task: untested-not-failing (bug B3) | Branch: fix/untested-not-failing | Decision: D??? | Patch: P???

## Round 1  (2026-12-02, commit 325bb1db, base fix/audit-input-cut 8d470591)

Verdict: Approved with comments

No must-fix. The code does what the spec asks, the vendored lines equal what the script derives, old audits read as before apart from the two accepted changes, and the failing-first claim is true. Four should-fix items: one rare path that is worse than the base, one label that is untrue for a version conflict, one misclassification that the decision record does not list, and three guards with no test. Four notes. Paths are under `sutra-pro/`; `<scratch>` is the session's scratch folder, outside every worktree; `<base>` is the clean worktree of 8d470591.

Counts: 0 P1, 4 P2, 4 P3.

### Findings

| ID | Sev | File:line | Finding | Evidence | Smallest fix |
|---|---|---|---|---|---|
| R1-1 | P2 | `sutra_app/engine/j2.py:14895` (`_unchecked`), `:6864` (`_real_run_next`), `:8222-8240` | An item that is both blocked by its builder and machine-class (Audit passed it, its check did not run), with a planned real run still to run and nothing else open, now goes to Identity and then to Adaptation with nothing to fix. On the base the real run starts and the run ends. Cause: the ending and D433's ending set blocked items aside, `_unchecked()` does not, so `_real_run_next` refuses the run while `held` is empty and neither ending is taken (D433's needs no pending real run). Rare: every unchecked item must also be blocked. | Probe `p3` (`<scratch>/head/tests/engine/test_probe_b3.py`), head: `model calls: ['identity']`, `turn='adaptation'`, hand-off ends `Not workable yet: []`, `real_run receipts: 0`. Same probe on `<base>`: `Ran for real: python3 sort_files.py ... exited 0`, `real_run receipts: 1`, outcome `Done with open items: ... blocked: needs the mailbox key`. | In `_unchecked()` set blocked items aside as the ending does (both `workable` calls get `accepted + self._blocked_items()`), and add `p3` as a test. A blocked item then never holds a real run back, which is D433's rule. |
| R1-2 | P2 | `sutra_app/engine/j2.py:3642`, `:3656`; `tests/engine/test_untested_not_failing.py:28`, `:257` | The reason of `env_bad_pin` is untrue for one of its two markers. A version conflict (`ResolutionImpossible`) reads "check could not run because its requirements.txt names a package or version that does not exist", but `requests==2.31.0` and `urllib3==1.21` both exist. C4 shortened the sentence; spec.md's own note on row 1c-pin says a sentence that is untrue "for two pins that each exist and cannot be installed together" was the reason for the new code. The test pins the untrue label for the `version-conflict` case. | Read: `NOT_RUN["env_bad_pin"]`, `PIP_NO_SUCH_PIN`; the test's `PIP_CONFLICT` case asserts `f"({BAD_PIN})" in text`; `42 passed`. implementation.md line 101 still holds the earlier, true sentence. | One of: put "or cannot be installed with the others" back into the reason (j2.py through P59's first edit, spec, D477, the test's `BAD_PIN`), or take `ResolutionImpossible` out of `PIP_NO_SUCH_PIN`. The owner's choice. |
| R1-3 | P2 | `sutra_app/engine/j2.py:3657`, `:6795`; `docs/DECISIONS.md:3440` (D477 "Known limits") | An index that answers with an HTTP error (403 from a firewall, 5xx in an outage) is classed `env_bad_pin` (build): Adaptation is asked to fix a pin that is fine, and twice opens the repeat question. pip prints the sign "Could not fetch URL" at debug level for every cause but an SSL error, so at the verbosity the engine uses the output is only "(from versions: none)" and "No matching distribution found", with no retry line. D477 lists "Could not fetch URL" as a sign and does not list this case as a limit. No regression: before this change every such item read "built but failing". | Read, not run: pip 24.0 as bundled with the venv's Python (`ensurepip/_bundled/pip-24.0-py3-none-any.whl`, `pip/_internal/index/collector.py`): `_handle_get_simple_fail` has `if meth is None: meth = logger.debug`; only the `SSLError` branch passes `meth=logger.info`; `NetworkConnectionError`, `RetryError`, `ConnectionError`, `Timeout` use the default. `session.py`: `status_forcelist=[500, 502, 503, 520, 527]` (retried with no "connection broken by" line). Probe `p7`: that text gives `bad_pin = True`. | Add the case to D477's "Known limits" and to spec.md's. No text rule can tell it from a misspelled name at this verbosity; a code fix would need pip's `-v` in `runenv.py`, which is its own patch. |
| R1-4 | P2 | `sutra_app/engine/j2.py:8233`, `:8250`; `tests/engine/test_untested_not_failing.py` (no test) | Two guards the decision record names have no test. (a) Blocked items set aside before the ending's "every open line is the machine's" test, the very point the owner's condition turns on. (b) FR-16's rule that an empty signature is never "the same failure", one of the two accepted old-audit changes: the `[machine]` case of the repeat test ends through the machine-only ending before the rule is read. | Mutations in a scratch copy of the engine, the new file run on it: `real = workable(last, machine=False)` (M27): `42 passed`. `and failure_signature(recent[1])` replaced by `and True` (M4): `42 passed`. Probes show both behaviours are right on head: `p1` (one blocked, one unchecked item) ends `Done with open items: ... (could not be checked: ...); done-when item 1: ... blocked: needs the mailbox key`, no model call; `p4` (one unbuilt, one unchecked item, two audits) has signatures `[[], []]`, no limit event, hand-off to Adaptation, where the base asks "The same problem came back twice". | Two tests: `p1` and `p4` as written in the probe file. |
| R1-5 | P3 | `sutra_app/engine/j2.py:14928`, `:7889` | Two more mutations pass all 42 cases: `waiting.pop(c["id"], None)` removed (M13: an entry left by an earlier check of the same condition would label a rerun that then ran and failed as "did not run"), and `not waiting and` removed from `_item_status` (M14: FR-8's order, "not built" before the not-run status). Head is right in both (probe `p9`: after a check outside a turn left `{'C2': ...}`, an audit whose rerun ran and failed has `mechanical == {}`). | Mutation runs: `42 passed` each. | One assert each, if wanted: `p9`; an item with a registered workflow and a not-run row reads "not built". |
| R1-6 | P3 | `sutra_app/engine/j2.py:8238-8240` | In the ending with a blocked item beside an unchecked one, the system line and the message to the Requester say "Everything else is built and passes" and name only the unchecked item. The outcome names both. | Probe `p1`: system line as quoted; `to_requester` is built from `self._unchecked()` only (read). | Add `self._open_items()` to the message's list, as D433's ending does. |
| R1-7 | P3 | `docs/DECISIONS.md:3433-3441` (D477) | The record states the ending's condition correctly (see owner check 2). Three things it leaves out: work the Requester left unbuilt (parked, D468) is set aside too (`_blocked_items` includes it); what the render-check change means for a saved page audit in full (the run ends at once, no real run starts, no playbook, the email says "with open items"); a flaky network that recovers before a real bad pin is classed machine (the retry line is still in the tail), so no fix is asked. | Read: `j2.py:12657-12663`; probe `p5` (head: ending with no model call; base: Identity is called); `PIP_NETWORK` test order in `:6795`. | Three sentences in D477. |
| R1-8 | P3 | `docs/ai/untested-not-failing/implementation.md:19-25`, `:101` | The commit table has three rows; the branch has five commits (38407efd and 325bb1db are missing). Line 101 gives `env_bad_pin`'s earlier sentence, which C4 replaced. | Read at HEAD; `git log --oneline 8d470591..HEAD` gives five. | Two rows; one sentence. |

Things I looked for and did not find:

- A producer of `pass: None` without the right cause. `sandbox_rerun` (3 sites: `no_sandbox_command`, `env_not_installed` refined by `_rerun_cause`, `could_not_start`), `_run_item_check` (`no_browser` for the render check, `no_test_runner`, `no_browser` for tap targets and behaviour steps), the runner's generic `except` and any other `None` from `run_check`: `check_error` at the gate (probe `p8`: `{'F-1': {'cause': 'check_error'}}`). A timeout, exit 1 and an import crash stay "Code ran" with no entry (the three guard cases; mutation M22 fails 9 cases).
- A change to D470. The diff has no line in `repaired_checks`, `target_ok` or `_target_warning`; the real-run receipt condition (`j2.py:12763-12767`) is unchanged; `test_p54_*` pass in the whole patches file.
- A third change for an audit saved before this change. With no `not_run` key, `not_run()` is `None` for every row, so `workable`, `failure_signature`, `check_summary`, `_item_status`, `_gap_rows`, `_learn` and Adaptation's findings give the base's result. The only differences come from the two recorded rules (R1-7 asks for their consequences in words).
- A leak of `cond_not_run`. It is set only in `_folder_condition`, which runs only inside `_audit_doc`, which only `_turn_audit` calls; `_turn_audit` pops it; each check clears its own id first; it is read with `__dict__` so a rehydrated run without it works; it is never saved, and a crash before the audit is saved loses both together.
- A machine-class row reaching Adaptation, the repeat question, a lesson or a real run, or a build-class row dropped. Mutations M1, M2, M5, M6, M9, M10, M11, M17, M18 each fail at least one case.
- An import cycle (owner check 1).
- A rubric id equal to a condition id (it would let a condition's entry label a rubric row): rubric ids are `D-n` and `R-n`, condition ids have no hyphen, in every shipped type.
- A record the gate refuses: `check_record("receipts.jsonl", row)` with `bad_pin: true` and `check_record("audits.json", ...)` with entries for a row and a condition both pass (probe `p6`).
- A changed fixed prompt sentence. The prompt and golden tests give the base's five failing names and 32 `E` lines; no golden file is in the diff. The D249 note in `VENDORED.md` is true by reading: only data inside Identity's and Adaptation's prompts and `_learn`'s changes, only in a run with a not-run check or an unavailable render check.
- A changed file under `sutra_app/library/`, `sutra_app/ui/`, `tests/engine/golden/`, `tests/engine/legacy/` or `prototypes/`, or a change to anything #244 added: 15 files in the diff, none of them.
- Over-building. Every cause code is in the spec's producer table; `unchecked()` and `workable(machine=False)` each have several callers. `no_sandbox_command` is not reachable in the app since D462 (spec Q-9 says so).
- An owner name, login or home path in an added line: `grep` on the added lines, 0 hits; `tests/test_ownership.py` passes.
- The fixture-order fault (install-no-packages R1-1). The file takes `j2ft`, `j2`, `site_run`, `sort_run`, never `j2env`. The five pin cases call `_env_install` with `j2_runenv.plan` and `j2_runenv.install` both replaced; the gate's rerun then meets the made-up plan and returns before any process. Other cases start only `python3` on a made-up test file with no `requirements.txt`. `~/.j2` stayed empty.

### The owner's checks

**1. `fnodes/registry.py`, the import of `j2` inside `workable_problems`.**

(a) No cycle and no order problem. `j2.py` does not name `fnodes` anywhere (`grep -n fnodes sutra_app/engine/j2.py`: no line). `registry.py` imports only `j2_check` at module level and already imports `j2` inside six functions (`:61-80`, `:181`, `:202`, `:208`), two of which (`_is_page`, `_legacy_output`) `workable_problems` already called, so the function loaded `j2` before this change too. The cost is one `sys.modules` lookup per call. `tests/engine/test_engine_fn_registry.py` passes (in the 611).

(b) Leave it. Passing the helper in changes the signature at its caller (`registry.py:345`) and in two test files; moving `NOT_RUN` and `not_run` to a shared module moves about 40 lines and adds an import edit to the vendored file, for no gain over a pattern the file uses six times. If consistency is wanted: a four-line helper `_not_run_status(audit, x)` beside `_is_page`.

(c) There is a test: `test_workable_lines_and_the_function_registry_agree[item]`, `[condition]`, `[page]` assert `workable_problems(a) == lines` for a not-run row, a not-run condition and a page. Mutation M20 (`status = lambda x: None` in the registry copy): `3 failed, 39 passed`, those three.

**2. The machine-only ending.**

Code: `held and not real and not self._open_items(skip=self._blocked_items())`. `held` is `workable()` with accepted and blocked items set aside; `real` is the same without machine-class lines. So the ending is reached when at least one line is left after setting those aside, every such line is a machine-class row, a machine-class condition or the unavailable render check's line, and no item is unbuilt apart from blocked ones.

| case | the owner's sentence, read literally | code | right? |
|---|---|---|---|
| only machine-class items open | ends | ends | yes (AC-6) |
| a build-class item or a real failure open, alone or beside a machine-class one | does not end | does not end; Adaptation | yes; `test_an_open_build_class_item_never_reaches_the_machine_only_ending`, mutations M1 (`not real` dropped: 3 failed, this test among them) and M2 (2 failed, this test among them) |
| one blocked item beside one unchecked item | does not end (the blocked item is open and not machine-class) | ends, outcome names both | code is right: Adaptation cannot supply the Requester's fact, and D433's ending does the same. Probe `p1`. No test (R1-4a) |
| one accepted item beside one unchecked item | ends, if "open" leaves accepted items out | ends, outcome names the unchecked one | yes. Probe `p2` |
| an item the Requester left out | not open | gone from `done_when`, so the next audit has no row for it | yes, by reading (`j2.py:7697-7757`). "Leave out" is never offered for a machine-class item |
| a planned real run that has not run, items machine-class | says nothing | ends, no real run, outcome starts `Done with open items: W-2's real run has not run.` | yes, by spec FR-6 (AC-17) |
| an unbuilt item beside an unchecked one | does not end | does not end; Adaptation, no repeat question | yes. Probe `p4` |
| one item both blocked and machine-class, a real run pending, nothing else | not covered | no ending, no real run, a fix round with nothing to fix | no: R1-1 |
| a rubric failure, a render problem, an unmet page condition N2 or N3 | does not end | does not end | yes (N2 and N3 are the known limit Q-10) |

The decision record states the code's condition: "exactly when at least one item is open and every open item is machine-class (an item the Requester accepted, or one blocked on a fact only the Requester has, is set aside first, as D433's own ending does; an open build-class item or a real failure always goes to Adaptation)". It leaves out the parked items (R1-7).

**3. The pip rule.**

- The five texts read as pip 24.0 output: the yanked-versions line then "No matching distribution found for requests==99.0"; "(from versions: none)" for a name that does not exist; "Cannot install ... conflicting dependencies", the "The conflict is caused by:" block on stdout, "ResolutionImpossible: for help visit ..."; "Retrying (Retry(total=0, ...)) after connection broken by 'NewConnectionError(...)'" then the same two ERROR lines; "Invalid requirement" with its hint. The retry line's wording equals urllib3's format string in the bundled wheel (`"Retrying (%r) after connection broken by '%r': %s"`).
- Classes: the first three `env_bad_pin`, the last two `env_install_failed`; all five cases pass. The label of the third is untrue (R1-2).
- Order: one expression, `marker and not network`, so a network sign always wins. Mutation M3 (network test removed): `1 failed`, the `no-network` case.
- Case: the tests are case-sensitive and pip's wording is fixed ("connection broken by" lower case, "No matching distribution" with a capital N). Mutation M28 (markers in lower case): the three bad-pin cases fail.
- The 2,000-character tails (`runenv.py:40`, `:52-56`: the last 2,000 of stdout and of stderr, each): a real no-network failure cannot lose its network lines while the marker stays. The retry lines and both ERROR lines are on stderr, the retry lines come directly before the ERROR lines, pip's default is 5 retries (`cmdoptions.py`), and one line is about 323 characters. Probe `p7`: 5 lines, stderr 1,776 characters, all kept; 10 and 40 lines, cut to 2,000, a network sign and the marker both kept. The sign is pushed out only by about 1,840 characters of stderr after the last retry line, which in practice is a long "(from versions: ...)" list, printed only when the index answered, and then the pin really is bad.
- Two limits the record does not hold: an HTTP error answer from the index (R1-3), and a network that recovers before a real bad pin (R1-7).

### Spec coverage

| AC | Test (`tests/engine/test_untested_not_failing.py`) | 8d470591 (my run) | HEAD | Would it fail if the behaviour broke? |
|---|---|---|---|---|
| AC-1 | `the_gate_row_says_could_not_run_and_the_audit_keeps_the_cause` | fail | pass | yes (M22) |
| AC-2 | `the_limit_question_labels_a_machine_class_item` | fail | pass | yes (M12, M26) |
| AC-3 | `adaptation_is_not_asked_to_fix_a_machine_class_item` | fail | pass | yes (M9, M11) |
| AC-4 | `the_signature_and_the_repeat_question` (2 cases) | fail | pass | signature yes (M17); the empty-signature rule no (R1-4b) |
| AC-5 | `no_lesson_from_a_check_that_did_not_run` | fail | pass | yes (M5); it has its own positive control |
| AC-6 | `a_run_with_only_unchecked_items_ends_with_them_named` | fail | pass | yes (M8) |
| AC-7, AC-8 | `the_environment_causes` (5 cases), `the_limit_question_labels_a_build_class_item`, AC-3's test | fail | pass | yes (M23: the latest row); FR-8's order no (R1-5) |
| AC-9, AC-10, AC-11 | `a_check_that_ran_and_failed_is_unchanged` (3 cases) | pass | pass | yes (M22) |
| AC-12 | `each_producer_names_its_cause` (5 cases) | fail | pass | yes; behaviour steps share the tap-targets line and have no case of their own |
| AC-13 | `a_result_without_a_cause_and_an_unknown_saved_code_read_as_check_error` | fail | pass | yes (M19) |
| AC-14 | `the_folder_condition_keeps_its_cause_in_mechanical`, `the_folder_condition_in_the_flow` | fail | pass | yes (M10, M18); the stale-entry clear no (R1-5) |
| AC-15 | `a_condition_whose_rerun_ran_is_unchanged` | pass | pass | yes (M22) |
| AC-16 | `a_malformed_target_is_still_a_pass_with_a_warning`; `test_p54_*` in the patches file | pass | pass | yes |
| AC-17 | `no_real_run_starts_and_a_passing_receipt_does_not_pass_the_item` | fail | pass | yes (M6) |
| AC-18 | `the_saved_audits_are_valid_records_and_an_old_audit_reads_as_before` | fail | pass | yes; probe `p6` adds the receipt row |
| AC-19 | `a_restart_keeps_the_labels_and_the_signature` | fail | pass | yes (M17) |
| AC-20 | `the_document_summary_lists_it_apart` | fail | pass | yes (M25) |
| AC-21 | `workable_lines_and_the_function_registry_agree` (3 cases) | fail | pass | yes (M20) |
| AC-22 | the listed files | n/a | all pass | confirmed: runs 4 and 5 |
| AC-23 | the prompt and golden tests | n/a | the base's names | confirmed: run 6 |
| AC-24 | the listed files | n/a | the base's 8 names | confirmed: run 3 |
| AC-25 | reading | n/a | holds | temp folders, mock model, no network, no install |
| AC-26 | `a_stage_with_unchecked_items_says_so_and_takes_them_along` | fail | pass | yes (M15, M24) |
| AC-27 | `a_pin_that_does_not_exist_is_a_build_fault` (5 cases) | fail | pass | yes (M3, M21, M28); the third case pins an untrue label (R1-2) |
| AC-28 | `no_playbook_from_a_run_with_unchecked_items` | fail | pass | yes (M7) |
| AC-29 | `the_milestone_email_says_done_with_open_items` | fail | pass | yes (M16) |
| the C4 guard | `an_open_build_class_item_never_reaches_the_machine_only_ending` | fail (no `not_run` on the base) | pass | yes (M1, M2) |

All 30 FR have a test except three clauses: FR-21's "blocked items set aside" (R1-4a), FR-16's empty signature (R1-4b), FR-8's order (R1-5). No code without a requirement. Deviations from architecture.md are the eight implementation.md lists; none changes behaviour beyond what the owner's conditions and C4 say.

### Tests run

One pytest process at a time. `PY` is `scripts/py`. Each run with `-p no:cacheprovider` and `PYTHONDONTWRITEBYTECODE=1`.

| # | Command | Result |
|---|---|---|
| 1 | Failing-first: the new test file copied to `<scratch>/baseline/tests/engine/` beside links to `<base>`'s conftests, helpers and test files, run from `<base>`: `PY -m pytest --rootdir <scratch>/baseline <scratch>/baseline/tests/engine/test_untested_not_failing.py` | 37 failed, 5 passed; the engine in the tracebacks is `<base>`'s `j2.py`. The 5 are the guards (AC-9, AC-10, AC-11, AC-15, AC-16) |
| 2 | The failing names against `~/Downloads/sutra-run-blockers-logs/b3_red.log` (`34 failed, 5 passed`, 39 cases) and `b3_c4_red.log` (`4 failed, 38 passed`) | the same 34 names but the three pin cases, which C4 renamed and made five, plus the C4 guard test: 34 + 2 + 1 = 37. `b3_c4_red.log`'s four are the three bad-pin cases and `no-network`, as claimed. No test is claimed red that passes on the base |
| 3 | HEAD: `PY -m pytest tests/engine/test_untested_not_failing.py tests/engine/test_engine_vendor.py tests/test_diagram_decisions.py tests/test_ownership.py tests/library/test_lib_records.py` | `8 failed, 203 passed, 1 skipped`. The 8 are the base's (3 of the vendor file, 5 of the records file, the names in implementation.md); the 42 new cases, the id-list test and the mark test pass |
| 4 | HEAD: `PY -m pytest tests/engine/test_engine_patches.py` (whole, no `-k`) | exit 0, 594 passed. This run is after C4, which the lead's gate did not cover |
| 5 | HEAD: `PY -m pytest tests/engine/test_run_blockers.py tests/engine/test_install_no_packages.py tests/engine/test_engine_fn_registry.py tests/engine/test_sandbox_runtime.py tests/orchestrator/test_step_words.py` | `611 passed` |
| 6 | HEAD: `PY -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py` | `5 failed, 52 passed, 3 skipped`; the same 5 names as `b3_goldens_before.log`, 32 `E` lines in both |
| 7 | Probes `<scratch>/head/tests/engine/test_probe_b3.py -s` on HEAD; `p3`, `p4`, `p5` also on `<base>` | 9 passed on HEAD; the printed lines are the evidence quoted above |
| 8 | Mutations: the branch's `sutra_app` copied to `<scratch>/mut`, one change there, the new test file run with that copy first on the path (`<scratch>/mutate.py`) | see "Mutations" |

Vendoring (no pytest): the pin `ee659fb5...` extracted with `git archive ... prototypes/j2` into `<scratch>/pin`; each worktree's own `vendor_j2.py --source <pin> --commit <pin> --dest <scratch>/before|after`: `527 files written` twice.

| check | result |
|---|---|
| derived `j2.py` before against after, and the repository's `j2.py` at 8d470591 against HEAD | 223 changed lines each; `cmp` of the two lists: equal |
| `before` against `after`, whole trees | two files differ: `j2.py` and `VENDORED.md` |
| the repository's `VENDORED.md` against the derived one | byte-equal on the branch and on the base |
| `vendor_j2.py --check` on the base and on the branch | the same output: `527 files, 30 problem(s)`, exit 1 |
| the six amended patches (P28, P29, P30, P42, P46, P55) | their own tests pass (run 4); every mark is found (the mark test, run 3); each row in `VENDORED.md` says "amended in D477" |
| `git diff --name-only 8d470591..HEAD` | 15 files; none under `sutra_app/library/`, `sutra_app/ui/`, `tests/engine/golden/`, `tests/engine/legacy/` or `prototypes/`; `tests/engine/test_audit_input_cut.py` untouched |
| `tests/engine/test_engine_vendor.py` | `range(1, 60)`, the mark `"P59": ("j2.py", "def not_run(")` |

#### Mutations

| mutation (scratch copy) | result |
|---|---|
| none | 42 passed |
| M1 the ending's `not real` dropped | 3 failed |
| M2 `workable(machine=False)` also drops the build class | 2 failed |
| M3 network signs ignored | 1 failed |
| M4 the empty-signature rule dropped | 42 passed (R1-4b) |
| M5 `_learn`'s guard | 1 failed |
| M6 `_real_run_next`'s guard | 1 failed |
| M7 the playbook guard | 1 failed |
| M8 `_goal_done`'s `or self._unchecked()` | 3 failed |
| M9, M10 Adaptation's rows, conditions | 4 failed, 1 failed |
| M11 the hand-off uses `fails` again | 1 failed |
| M12 "Leave out" offers a machine-class item | 4 failed |
| M13 the stale entry is not cleared | 42 passed (R1-5) |
| M14 `_item_status` without `not waiting and` | 42 passed (R1-5) |
| M15, M24 the stage's archived lines, the stage line | 1 failed each |
| M16 the email unchanged | 1 failed |
| M17, M18 machine rows, conditions kept in the signature | 5 failed, 1 failed |
| M19 an entry counts for a passing row | 1 failed |
| M20 the registry copy without the status | 3 failed |
| M21 `bad_pin` ignored | 3 failed |
| M22 every blocked row treated as not run | 9 failed |
| M23 the first receipt row, not the latest | 2 failed |
| M25 `check_summary` | 1 failed |
| M26 the closing line | 1 failed |
| M27 blocked items not set aside for `real` | 42 passed (R1-4a) |
| M28 markers in lower case | 3 failed |

`~/.j2`: `ls -A ~/.j2` printed nothing before the first run and after every run above. Both worktrees: `git status --short` printed nothing after the runs (before this file was written).

### Not verified

- A live run with a real pip. No install ran and nothing went to a network; the five texts were read, not captured again. pip 26.2.2's wording is the owner's check; R1-3 rests on pip 24.0's source as bundled, read from the wheel, not on a run against an index that answers 403 or 503.
- What C4 left ungated: the whole gate was run by the lead on 38407efd only. After C4 I ran the files in runs 3 to 6; the rest of the suite was not run on 325bb1db. The gate logs were not re-read name by name.
- A real model's reading of the new notes and lines; the beta app; `scripts/live_smoke.py`.
- A real restart of the app, a real email, a computer without a browser: made-up runs only.
- `prd` and `design_docs` goldens fail on the base already; equal error text shows no new first difference only.
- An older engine reading a new audit: by reading only.
- Whether D477 and P59 are still free at push time.
- R1-1 beyond the made-up run: how often Audit passes an item its builder set blocked.

### Earlier findings

None: this is round 1.
