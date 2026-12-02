# Plan: a check that did not run is not a failed build
Branch: fix/untested-not-failing (already cut; do not switch or create a branch)

Inputs: spec.md (Refined), architecture.md. Commands run from `sutra-pro/`. Numbers: `D???` and `P???` in `docs/ai` and in commit messages; the working numbers `D477` and `P59` in every other file (`scripts/vendor_j2.py`, `j2.py`, `VENDORED.md`, `docs/DECISIONS.md`, `docs/diagram/decisions.json`, the tests), because code reads them as digits.

The base. This plan was written against origin/main ff2ff094. Stage 4 starts from a tree that holds PR #244 (D476, P58): main after the merge, or the branch `fix/audit-input-cut`. #244 shifts line numbers in all six shared files, so every place below is found by its anchor text. A line number here is only a hint for ff2ff094. Each anchor was checked at ff2ff094: it occurs once in `j2.py`.

## Rules for every step

| rule | detail |
|---|---|
| commits | C1, C2, C3 below. T0, T3 and T4 make no commit |
| message | starts `D???:`, one plain sentence, patch id as `(P???)` |
| author | the identity the lead names for this task, passed on the command line (`git -c user.name=... -c user.email=... commit`). It is not written in any file |
| trailers | none: no Co-Authored-By, no other trailer |
| staging | `git add <each file named in the step>`; never `git add -A` or `git add .` |
| never | push, open a pull request, install the beta, release, `scripts/live_smoke.py`, re-record a golden |
| scope | `sutra-pro/` only. Never `prototypes/j2` (it is read through `git archive` only), `~/.sutra-pro`, `~/.sutra-pro-beta`, any real run folder |
| git | plain `git status`, `git log` and `git diff` are blocked by a hook: use `rtk git ...` or put `RTK_SKIP=1` in front |
| one pytest | one pytest process at a time on this machine. Before each run, make sure none is running. A run started in the background is waited for by its PID (`wait <pid>`), never by a `pgrep -f` loop |
| `test_engine_patches.py` | always the whole file, alone in its command, never with `-k` (fixture-order fault, `docs/ai/install-no-packages/ticket-R1-1.md`: a selection can set up `j2ft` after `j2env`, lose the fake interpreter and start the real pip) |
| the new test file | it imports `j2ft` and never `j2env`, `env_run` or a `p42_*` fixture, and no test in it calls `_run_tools`, the real `j2_runenv.install` or the real `j2_runenv.plan` on a folder with a `requirements.txt`. One test (AC-27) calls `_env_install`, with `j2_runenv.plan` and `j2_runenv.install` both replaced on the engine module, so it starts nothing: the plan is made up and patched on the engine module (`monkeypatch.setattr(j2ft.j2_runenv, "plan", ...)`). So no order or selection of its tests can reach a real interpreter, the default data folder or the network |
| `~/.j2` | must stay empty. Check before T0 and after every pytest run: `ls -A ~/.j2 2>/dev/null \| wc -l` prints 0. If it does not, stop and report |
| made-up runs only | pytest temp folders, the mock model, no network, no browser |
| test files | edited with the Write and Edit tools only, never with `sed -i` or a script |
| names and paths | no person's name, login or absolute home path in any file; write `~` (`tests/test_ownership.py`) |
| design | no design decision is made in stage 4. If a step cannot be done as written, or a test not named here turns red, stop and report |

Folders. Shell variables do not last between commands here, so every command names its folders in full:

| name in this plan | what |
|---|---|
| `S` | a folder `b3` in the session's scratch folder, made once in T0 |
| `S/j2src` | the extraction of the pin |
| `S/before`, `S/after_c1`, `S/after_c2` | the vendor script's output, each into a new empty folder |
| `L` | `~/Downloads/sutra-run-blockers-logs` |
| `PIN` | `ee659fb54aec75bf7f5139516791aee20a0474fa` (`BASELINE` in `scripts/vendor_j2.py`) |

## How failing-first is shown

1. T0 writes the new test file first and runs it on the unchanged code. The full output is saved to `L/b3_red.log`. Only then are the earlier patches amended (the owner's condition 1).
2. The file stays in the folder, untracked, while C1 and C2 are made. After each, the same command is run and the red list gets shorter (`L/b3_after_c1.log`, `L/b3_after_c2.log`).
3. C3 commits the file, all green.

Expected colours (not run in the design stage; T0 sees them). Test names carry no decision number, so a renumber never touches them.

| test (in `tests/engine/test_untested_not_failing.py`) | AC | base | after C1 | after C2 |
|---|---|---|---|---|
| `test_the_gate_row_says_could_not_run_and_the_audit_keeps_the_cause` | AC-1 | red | green | green |
| `test_a_result_without_a_cause_and_an_unknown_saved_code_read_as_check_error` | AC-13 | red | green | green |
| `test_each_producer_names_its_cause` (5 cases) | AC-12 | red | green | green |
| `test_the_environment_causes` (5 cases) | AC-7, AC-8 (the entries) | red | green | green |
| `test_the_limit_question_labels_a_machine_class_item` | AC-2, AC-7 (label, "Leave out") | red | green | green |
| `test_the_limit_question_labels_a_build_class_item` | AC-8 (label, header, "Leave out", `still`) | red | green | green |
| `test_the_document_summary_lists_it_apart` | AC-20 | red | green | green |
| `test_workable_lines_and_the_function_registry_agree` (3 cases) | AC-21 | red | green | green |
| `test_the_saved_audits_are_valid_records_and_an_old_audit_reads_as_before` | AC-18 | red | green | green |
| `test_a_restart_keeps_the_labels_and_the_signature` | AC-19 | red | red | green |
| `test_the_folder_condition_keeps_its_cause_in_mechanical` | AC-14 (entry, label, no key on the condition) | red | green | green |
| `test_the_folder_condition_in_the_flow` | AC-14 (signature, Adaptation) | red | red | green |
| `test_adaptation_is_not_asked_to_fix_a_machine_class_item` | AC-3, AC-7, AC-8 | red | red | green |
| `test_the_signature_and_the_repeat_question` (2 cases) | AC-4 | red | red | green |
| `test_no_lesson_from_a_check_that_did_not_run` | AC-5 | red | red | green |
| `test_a_run_with_only_unchecked_items_ends_with_them_named` | AC-6 | red | red | green |
| `test_no_real_run_starts_and_a_passing_receipt_does_not_pass_the_item` | AC-17 | red | red | green |
| `test_a_stage_with_unchecked_items_says_so_and_takes_them_along` | AC-26 | red | red | green |
| `test_a_pin_that_does_not_exist_is_a_build_fault` (3 cases: each marker, neither) | AC-27 | red (the two marker cases; the third is a guard of the entry and is red too) | green | green |
| `test_no_playbook_from_a_run_with_unchecked_items` | AC-28 | red | red | green |
| `test_the_milestone_email_says_done_with_open_items` | AC-29 | red | red | green |
| `test_a_check_that_ran_and_failed_is_unchanged` (exit 1, time limit, import crash) | AC-9, AC-10, AC-11 | green | green | green |
| `test_a_condition_whose_rerun_ran_is_unchanged` | AC-15 | green | green | green |
| `test_a_malformed_target_is_still_a_pass_with_a_warning` | AC-16 | green | green | green |

## Steps

| step | goal | size (hand-written lines) | Impact | Effort |
|---|---|---|---|---|
| T0 | scratch, baselines, goldens before, the new tests seen red | about 450 test lines | proof only | 2 h |
| C1 | the cause is written and labelled; D??? recorded | about 105 engine lines, written twice (script and file), plus about 60 with the edit wrappers, 15 notes, 8 registry, 6 vendor test, 14 decision records | high: true labels | 3 h |
| C2 | the flow follows the cause | about 45 engine lines, written twice, plus about 30 wrappers and notes | high: no fix round for the machine class | 2 h |
| C3 | the tests | the file from T0 | proof | 15 min |
| T3 | goldens after, records, `implementation.md` | 0 | proof | 45 min |
| T4 | the whole gate, by the lead | 0 | n/a | the lead's |
| total | | about 300 lines of engine text and records by hand (150 of them the mirror of the other 150), about 450 test lines, `VENDORED.md` copied from the script | | about 8 h |

The 200-line guide is met per mirrored file; C1 as a whole is over it because every engine line is written in the script and in `j2.py`. A third vendoring round would cost more than it saves (architecture.md D-7).

- [x] T0: Prepare, take the baselines, see the new tests fail (no commit)
  - Files: `tests/engine/test_untested_not_failing.py` (new, untracked until C3)
  - Change:
    1. Confirm the tree: `rtk git status` is clean but for `docs/ai/untested-not-failing/`; `rtk git log --oneline -3`. Note the commit the branch sits on and whether P58 is in it: `grep -c 'Edit("P58"' scripts/vendor_j2.py` (expected: more than 0).
    2. `ls -A ~/.j2 2>/dev/null | wc -l` prints 0.
    3. Make `S` and extract the pin (no network, nothing in the repository changes):
       ```
       mkdir -p S/j2src S/before
       (cd .. && RTK_SKIP=1 git archive ee659fb54aec75bf7f5139516791aee20a0474fa prototypes/j2) | tar -x --strip-components=2 -C S/j2src
       ```
    4. The vendor script's baseline, before `scripts/vendor_j2.py` is touched (`--check` only compares; `--dest` names an empty folder outside the repository):
       ```
       scripts/py scripts/vendor_j2.py --source S/j2src --commit ee659fb54aec75bf7f5139516791aee20a0474fa --check > S/check_before.txt; echo "exit $?" >> S/check_before.txt
       scripts/py scripts/vendor_j2.py --source S/j2src --commit ee659fb54aec75bf7f5139516791aee20a0474fa --dest S/before
       cmp S/before/sutra_app/engine/VENDORED.md sutra_app/engine/VENDORED.md
       ```
       Expected: the first ends `exit 1` with a `differs:` list that names `j2.py` and not `VENDORED.md` (main's own state, `docs/ai/install-no-packages/implementation.md`); `cmp` prints nothing. If `cmp` prints anything, stop and report: the script's `VENDORED.md` cannot be copied over later.
    5. Goldens before, on the untouched tree (one process, in the foreground):
       ```
       scripts/py -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py > ~/Downloads/sutra-run-blockers-logs/b3_goldens_before.log 2>&1; echo "exit $?" >> ~/Downloads/sutra-run-blockers-logs/b3_goldens_before.log
       ```
    6. Baselines of the existing files, each into `S/` (the later runs are compared with them by failing name and error text):
       ```
       scripts/py -m pytest tests/engine/test_engine_patches.py > S/base_patches.txt 2>&1
       scripts/py -m pytest tests/engine/test_run_blockers.py tests/engine/test_install_no_packages.py tests/engine/test_engine_fn_registry.py tests/engine/test_sandbox_runtime.py > S/base_engine.txt 2>&1
       scripts/py -m pytest tests/engine/test_engine_vendor.py > S/base_vendor.txt 2>&1
       scripts/py -m pytest tests/library/test_lib_records.py tests/orchestrator/test_step_words.py tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py > S/base_records.txt 2>&1
       ```
       Expected in `base_vendor.txt`: three failing names from main (`test_the_data_files_are_all_there`, `test_every_recorded_vendored_hash_matches_the_file`, `test_every_vendored_file_is_listed_and_every_listed_file_exists`). Whatever fails here is the baseline; it is not repaired in this task.
    7. Write the new test file. One test per row of the table above, each as its AC in spec.md says (Given, When, Then). Fixed points:
       - Imports: from `test_engine_patches`: `FT`, `j2`, `j2ft`, `make_run`, `mock_mode`, `passing_rows`, `site_run`, `sort_run` (with `# noqa: F401` for the fixtures, as `tests/engine/test_run_blockers.py:10-11` does); from `test_run_blockers`: `FILE`, `TEST`, `audit_passes`, `chk`, `folder_run`, `restore` (it imports it from `legacy_chain`); from `sutra_app.library.records`: `check_record`. Not imported: `j2env`, `env_run`, any `p42_*`, and `audited` (it gives the gate a `mechanical` it throws away).
       - An audit is made through Audit's own turn: `audit_passes(run, monkeypatch)` for a folder run, with `conds` for AC-14 (first `conds = run._conditions("")`, then `audit_passes(run, monkeypatch, conds)`). For AC-12's page cases the gate is called with one `mech` object that the test then puts into the audit it appends.
       - The rerun is patched on the engine module: `monkeypatch.setattr(j2ft, "sandbox_rerun", lambda *a, **k: {"pass": None, "exit": None, "not_run": "<code>", "evidence": "J2_SANDBOX_CMD is not set, so the test was not rerun"})`.
       - The environment cases (AC-7, AC-8) write no `requirements.txt`. They patch `j2ft.j2_runenv.plan` to return a made-up plan (`hash`, `packages`, `bad`, `problem`, `ready: False`, `requirements`, `dir` under `tmp_path`) and append made-up `env_install` rows to the run's own `receipts.jsonl`; the real `sandbox_rerun` then returns "not rerun" from that plan without starting anything.
       - AC-12 without a patched rerun: `monkeypatch.setenv("J2_SANDBOX", "1")` with `monkeypatch.setattr(j2ft.llm, "sandbox_cmd", lambda: "")`; `monkeypatch.setattr(j2ft.subprocess, "run", <a function that raises OSError>)` with `J2_SANDBOX=0`; `run.out["test_runner"] = None`; a page run with `mech = {"available": False, "note": "no browser"}` and a `render-check` item; a `tap-targets` item with `j2.j2_check.tap_targets` patched to return `{"available": False, "note": "no browser"}`.
       - AC-5 calls `run._learn(prev, cur)` itself, with one workflow `done` at a version between the two audits and `run.call` replaced by a recorder.
       - AC-6, AC-17 and AC-26 replace `run.call` by a function that fails the test when it is called, then call `run._identity_audit({})`. AC-26 sets `run.stages` to two kinds with the folder stage current and replaces `run._advance` by a stub that returns True.
       - AC-19 saves the run's files and restores them with `restore`, as `tests/engine/test_run_blockers.py` does.
    8. Fail fast (the owner's condition 1), after the red run and before any new code: make every in-place amendment of C1 step 1 and C2 step 1 (P42, P30, P28, P29, P46, P55) in `scripts/vendor_j2.py`, then derive into a new empty folder `S/failfast` and run `--check` into `S/check_failfast.txt`. Exit 2, or an edit reported as no longer applying, means a later edit holds an amended text: STOP and report, no workaround. Exit 0 and `diff S/check_before.txt S/check_failfast.txt` printing nothing: go on. Then `scripts/py -m pytest tests/engine/test_engine_patches.py` whole (never `-k`), compared with `S/base_patches.txt`. For the C1 commit the C2 amendments are taken out again and put back in C2.
  - Tests: `scripts/py -m pytest tests/engine/test_untested_not_failing.py > ~/Downloads/sutra-run-blockers-logs/b3_red.log 2>&1; echo "exit $?" >> ~/Downloads/sutra-run-blockers-logs/b3_red.log`
  - Done when: `b3_red.log` holds the full output and shows the "base" column. A test expected red that is green does not show the bug: tighten it until it is red for the right reason, or, if the old code really behaves well there, keep it as a guard and say so in `implementation.md`. A test expected green that is red: stop and report. `~/.j2` is empty.
  - Covers: NFR-7 (AC-25); the proof for FR-1 to FR-28

- [x] C1: The cause is written into `mechanical.not_run` and every label reads it; D??? is recorded
  - Files: `scripts/vendor_j2.py`, `sutra_app/engine/j2.py`, `sutra_app/engine/VENDORED.md`, `sutra_app/engine/fnodes/registry.py`, `tests/engine/test_engine_vendor.py`, `docs/DECISIONS.md`, `docs/diagram/decisions.json`
  - Change, in this order:
    1. `scripts/vendor_j2.py`, amendments in place. Each is made inside the existing `new` string of the earlier patch's edit in `J2_EDITS`; its `old` string is not touched; each changed line ends with or sits under a comment `# P59 (D477)`.

       | earlier patch | find its edit by this text in `new` | change (architecture.md "Interfaces") |
       |---|---|---|
       | P42 | `return {"pass": None, "exit": None, "sha256": sha, "evidence": "the test was not rerun: " + env_missing(env)}` | the result gains `"not_run": "env_not_installed"` |
       | P42 | `    def _env_install(self, w, cwd):`, the receipt's `json.dumps` | the owner's condition 3: the receipt of a failed install whose `stdout` or `stderr` holds a marker of `PIP_NO_SUCH_PIN` gains `"bad_pin": True` |
       | P30 | `def _run_item_check(self, text, chk, built, mech):` | (a) the "render check didn't run" result gains `"not_run": {"cause": "no_browser"}`; (b) the "names no test runner" result gains `"not_run": {"cause": "no_test_runner"}`; (c) `return {"pass": rr["pass"], "evidence": rr["evidence"]}` also returns `"not_run": self._rerun_cause(rr, folder)` when `rr["pass"] is None`; (d) the last `return run_check(...)` returns that result with `"not_run": {"cause": "no_browser"}` when its `pass` is None and the type is `tap-targets` or `behavior-steps`; (e) the docstring says a result that did not run names its cause |
       | P30 | the same edit, the three lines that start `results[i] = {**row, "verdict": "BLOCKED_BY_EVIDENCE", "pass": False,` | for a result whose `pass` is None: the entry (`res.get("not_run")`, else `{"cause": "check_error"}`) is written to `mech.setdefault("not_run", {})[row["id"]]` and the note starts "Code could not run this item's check"; for `False` the note is today's. The gate's docstring gains one sentence "Amended in P59 (D477): ..." |

    2. `scripts/vendor_j2.py`, own edits: `Edit("P59", "j2.py", old, new)`, appended at the end of `OTHER_EDITS`, after its last edit (P58's; P57's if P58 is not in the tree). `old` is exactly the anchor; `new` is the changed text and holds `P59 (D477)` at least once. The update of the comment on `Edit.patch` ("P1" .. "P59") goes with it.

       | # | anchor (`old`) | `new` does this |
       |---|---|---|
       | O1 | `def workable(audit):` and its newline | before it: `PIP_NO_SUCH_PIN`, `NOT_RUN` (with `env_bad_pin`, build), `NOT_RUN_BUILD`, `NOT_RUN_MACHINE`, `not_run(audit, x)`, `unchecked(audit, x)`; the line becomes `def workable(audit, machine=True):` |
       | O2 | the two lines `    out = [f"done-when item {num(r)} ({r['id']} {r['verdict']}): {r['criterion']}" for r in audit["results"]` and `           if not r["pass"] and r["criterion"] not in ok]` | a not-run row's line is `done-when item <n>: <criterion> (<status>)`; with `machine=False` an `unchecked` row is left out |
       | O3 | the two lines `                + [f"necessary condition {c['id']} not met: {c['text']} ({c['evidence']})"` and `                   for c in audit.get("conditions") or [] if blocks(c)])` | a not-run condition's bracket holds its status; with `machine=False` an `unchecked` condition is left out |
       | O4 | the five lines from `    out += [f"necessary condition {c['id']} not met: {c['text']} ({c['evidence']})"` to the `return out + [f"render check didn't run, ...` line | the same for the page branch; with `machine=False` the render check's line is left out |
       | O5 | the three lines from `    unmet = [r["criterion"] for r in res + rub if not r["pass"]]` to the "Still failing:" line | not-run rows go after " Could not be checked: " |
       | O6 | `    return STILL.get(status) or f"still {status}"` | first the two starts: "its check still could not run", "still not checked" |
       | O7 | the two lines `    if f"({REJECTED}: " in g:      # its reason ...` and `        return REJECTED` | after them, the same test for the two starts, giving "check could not run" and "could not be checked" |
       | O8 | the two lines `    if "built but not checked yet" in kinds:` and the "Some parts were built after the last check" line | after them: when "could not be checked" is in `kinds`, the line "Some parts could not be checked on this computer, so they are not confirmed." |
       | O9 | `        waiting = bool(st & {"registered", "held", "running", "failed"})     # funded work not built (yet)` | after it: when not `waiting` and `self._not_run(text)` answers, return its status |
       | O10 | `                             "drop": st != "built, not checked yet" and not (left and must_keep(t, self.goal))})` | also not when `st` starts with `NOT_RUN_MACHINE` |
       | O11 | the two lines `                rows.append({"name": short(t) if t in rubric else t, "text": t, "status": "failing",` and `                             "drop": False})` | the status is `self._not_run(t)`'s, else "failing" |
       | O12 | `        return {"pass": None, "exit": None, "evidence": "J2_SANDBOX_CMD is not set, so the test was not rerun"}` | gains `"not_run": "no_sandbox_command"` |
       | O13 | the two lines `        return {"pass": None, "exit": None, "sha256": sha,` and `                "evidence": f"the sandbox could not start: {e}" if cmd else f"the test could not start: {e}"}` | gains `"not_run": "could_not_start"` |
       | O14 | `    def _folder_condition(self, c):` and its newline | before it: the methods `_rerun_cause`, `_not_run`, `_unchecked`, each with a docstring that starts `P59 (D477):` |
       | O15 | `            rr = sandbox_rerun(folder, self.out.get("test_runner") or (), t, builder_timeout())` | after it: when `rr["pass"] is None`, the entry is kept in the run attribute `cond_not_run` under `c["id"]` (created when missing) |
       | O16 | `        self._flag_unpaid(results)` | before it: `cond_not_run` is taken off the run object and, when it held anything, merged into `mech.setdefault("not_run", {})` |

    3. `scripts/vendor_j2.py`, `PATCH_NOTES`: a new `"P59"` after the last entry: `(D477, prompt-changing per D249 only in a run where a check did not run or a page's render check is not available, which no golden scenario reaches)`, then what C1 does in two or three sentences (the key and its shape, the helper, the labels, that the P42 and P30 lines are amended in place). Append to `PATCH_NOTES["P42"]` and `PATCH_NOTES["P30"]`: `; amended in D477 (P59): a result that did not run names its cause (not_run)`.
    4. Derive and compare:
       ```
       mkdir S/after_c1
       scripts/py scripts/vendor_j2.py --source S/j2src --commit ee659fb54aec75bf7f5139516791aee20a0474fa --dest S/after_c1
       diff S/before/sutra_app/engine/j2.py S/after_c1/sutra_app/engine/j2.py > S/j2_derived_c1.diff
       ```
       Exit 2 with `vendor_j2: j2.py: P.. expects its anchor ...` or `... after all edits ...` is a mistake in 1 or 2: fix it there. The diff must show only the places of the two tables above.
    5. `sutra_app/engine/j2.py`, by hand, the same lines at the same anchors. Then prove it is the same text:
       ```
       grep '^[<>]' S/j2_derived_c1.diff > S/derived_c1.txt
       RTK_SKIP=1 git show HEAD:sutra-pro/sutra_app/engine/j2.py | diff - sutra_app/engine/j2.py | grep '^[<>]' > S/applied_c1.txt
       diff S/derived_c1.txt S/applied_c1.txt
       ```
       The last command prints nothing.
    6. `sutra_app/engine/VENDORED.md`: copy the script's file, `cp S/after_c1/sutra_app/engine/VENDORED.md sutra_app/engine/VENDORED.md`. It brings the P59 row, the amended notes, the shifted ranges, `,P59` in the `j2.py` row and the derived hash in that row's last column (the hash of the script's `j2.py`, as on main; not the output of `shasum` on the repository's file).
    7. `--check` shows no new problem:
       ```
       scripts/py scripts/vendor_j2.py --source S/j2src --commit ee659fb54aec75bf7f5139516791aee20a0474fa --check > S/check_c1.txt; echo "exit $?" >> S/check_c1.txt
       diff S/check_before.txt S/check_c1.txt
       ```
       The `diff` prints nothing.
    8. `sutra_app/engine/fnodes/registry.py`, `workable_problems`: the same two line forms as O2 to O4 for the default call (a not-run row's line, a not-run condition's bracket), asking `j2.not_run(audit, x)` with `from sutra_app.engine import j2` inside the function, as `_legacy_output` does. No `machine` argument there.
    9. `tests/engine/test_engine_vendor.py`, the only existing test file this task edits (table below).
    10. `docs/DECISIONS.md`: append after the last decision `## D477 — A check that did not run is not a failed build: its cause is kept in the audit and decides the label and the flow (P59; amends D433; D249 applies)` with Sources (run R3's rows as spec.md "Problem" quotes them, spec.md, the owner's decisions and answers of 2026-12-02), Decided (architecture.md "Approach" and "Data model" in a few sentences, with the cause table's ten codes and their class), Why, Rejected (architecture.md "Alternatives considered", and PASS_WITH_WARNING as D470 rejected it), Known limits (spec Q-9 and Q-10, with their tickets; the "Chrome ran but the page never reported" case; `bad_pin` rests on pip's wording; an older engine shows such a row as a failure), the two accepted changes that reach an old audit (two empty signatures are no longer "the same failure", a fix; an unavailable render check's line counts as machine), the one rule that reads the installer's output and why, Diagram (label "a check that did not run is not a failure (P59)", pill on band:DEPARTMENT RUNTIME).
    11. `docs/diagram/decisions.json`: after the last entry, `{"id": "D477", "label": "a check that did not run is not a failure (P59)", "anchor": "band:DEPARTMENT RUNTIME"}`, in the file's own layout.
  - Tests, one command at a time:
    ```
    scripts/py -m pytest tests/engine/test_untested_not_failing.py > ~/Downloads/sutra-run-blockers-logs/b3_after_c1.log 2>&1
    scripts/py -m pytest tests/engine/test_engine_patches.py > S/c1_patches.txt 2>&1
    scripts/py -m pytest tests/engine/test_run_blockers.py tests/engine/test_install_no_packages.py tests/engine/test_engine_fn_registry.py tests/engine/test_sandbox_runtime.py > S/c1_engine.txt 2>&1
    scripts/py -m pytest tests/engine/test_engine_vendor.py > S/c1_vendor.txt 2>&1
    scripts/py -m pytest tests/library/test_lib_records.py tests/orchestrator/test_step_words.py tests/test_diagram_decisions.py tests/test_ownership.py tests/test_docs.py > S/c1_records.txt 2>&1
    ```
  - Done when: `b3_after_c1.log` shows the "after C1" column; each of the four other outputs has the same failing names and error text as its `base_*.txt` (in the vendor file the same three, with new hash values in one of them; its id-list test and mark test pass); the two `diff` proofs print nothing; `~/.j2` is empty
  - Commit: `git add scripts/vendor_j2.py sutra_app/engine/j2.py sutra_app/engine/VENDORED.md sutra_app/engine/fnodes/registry.py tests/engine/test_engine_vendor.py docs/DECISIONS.md docs/diagram/decisions.json`
    message: `D???: a check that did not run keeps its cause in the audit and is labelled by it (P???)`
  - Covers: FR-1 to FR-5, FR-7 to FR-14, FR-22 (the line's form), FR-25 (entry and label), FR-26, FR-27, NFR-2, NFR-3, NFR-5, NFR-6, NFR-8

- [x] C2: The flow follows the cause
  - Files: `scripts/vendor_j2.py`, `sutra_app/engine/j2.py`, `sutra_app/engine/VENDORED.md`
  - Change, in this order:
    1. `scripts/vendor_j2.py`, amendments in place (same rules as C1):

       | earlier patch | find its edit by this text in `new` | change |
       |---|---|---|
       | P28 | `def failure_signature(audit):` | no entry for a row or condition `unchecked` is true for; `<criterion>\|<cause>` for a build-class row and `<id>\|<cause>` for a build-class condition; everything else as it is. The `old` string, which holds the same function as J2 wrote it, is not touched |
       | P29 | the edit whose `new` starts `        same = len(recent) == 2 and failure_signature(recent[0]) == failure_signature(recent[1]) and fails` | `same` is also false when `failure_signature(recent[1])` is empty. Only the first line of `new` changes |
       | P46 | `    def _real_run_next(self, r):` | first statement after the docstring: return False while `self._unchecked()` is not empty |
       | P30 | `        if open_rr or opened or (rest and self.real_runs_done):` | the last clause is `(rest and (self.real_runs_done or self._unchecked()))` |
       | P55 | `            rr = "; ".join(self._real_run_open()).rstrip(".")      # P55 (D471)` | joins `self._real_run_open() + self._unchecked()` |
       | P55 | `        if rr := self._real_run_open():      # P55 (D471)` | `self._real_run_open() + self._unchecked()` |

    2. `scripts/vendor_j2.py`, own edits, appended after C1's:

       | # | anchor (`old`) | `new` does this |
       |---|---|---|
       | O17 | `        rr = self._real_run_nums()` and its newline (in `_identity_audit`) | before it: `real` is `workable` of the latest audit with accepted and blocked items set aside (as the `held` line above does) and `machine=False`; when there is an audit, `fails` is not empty, `real` is empty and `self._open_items(skip=self._blocked_items())` is empty: post the system line of FR-21 and return `self._goal_done({"to_requester": "Everything else is built and passes. Not checked on this computer: " + "; ".join(self._unchecked())})` |
       | O18 | the two lines `                          "Not workable yet: "` and `                          f"{json.dumps(fails, ensure_ascii=False)}")` | lists `workable(last, machine=False)` in place of `fails` |
       | O19 | the three lines from `                 if not r.get("pass") and not self._is_accepted(r)]       # what the Requester accepted isn't reworked` to `                  for c in (last or {}).get("conditions") or [] if blocks(c) and c["id"] not in self.accepted]` (in `_turn_adaptation`) | rows and conditions `unchecked(last, ...)` is true for are left out |
       | O20 | `                 for r in prev["results"] + prev.get("rubric", []) if not r["pass"] and r["criterion"] in now_ok]` (in `_learn`) | and `not_run(prev, r)` is None |
       | O21 | the two lines `        if self.memory and not self.docset:` and `            self._save_playbook()` (in `_goal_done`) | the owner's condition 2: and `self._unchecked()` is empty |
       | O22 | `        built = j2_send.milestone(project, tag, len(self.sites) or None, checks, summary)` (in `_milestone`) | after it, while `self._unchecked()` is not empty: the subject gains " with open items" and the body the line "Done with open items: <n> could not be checked on this computer." |

    3. `PATCH_NOTES`: `"P59"` gains what C2 does (the signature, the repeat rule, Adaptation's findings and hand-off, the lesson, the ending, no real run, the stage lines). Append `; amended in D477 (P59): ...` with a few words each to `PATCH_NOTES` of P28, P29, P46 and P55; P30's sentence from C1 gains "and the outcome is never Done: while a check could not be run".
    4. Derive into `S/after_c2` (a new empty folder), `diff S/after_c1/sutra_app/engine/j2.py S/after_c2/sutra_app/engine/j2.py > S/j2_derived_c2.diff`, apply the same lines to `sutra_app/engine/j2.py` by hand, and prove it as in C1 step 5 (`derived_c2.txt` against `applied_c2.txt`; the `git show HEAD:` side is now C1's file).
    5. `cp S/after_c2/sutra_app/engine/VENDORED.md sutra_app/engine/VENDORED.md`, then `--check` into `S/check_c2.txt`; `diff S/check_before.txt S/check_c2.txt` prints nothing.
  - Tests, one command at a time: the five commands of C1 with `c2` in place of `c1` in the output names (the first into `~/Downloads/sutra-run-blockers-logs/b3_after_c2.log`)
  - Done when: `b3_after_c2.log` is all green; the four other outputs match their `base_*.txt` by failing name and error text; the proofs print nothing; `~/.j2` is empty
  - Commit: `git add scripts/vendor_j2.py sutra_app/engine/j2.py sutra_app/engine/VENDORED.md`
    message: `D???: a check the machine stopped is not sent to Adaptation, is no repeat failure and ends the run with it named (P???)`
  - Covers: FR-6, FR-15 to FR-23, FR-25 (flow), FR-28, NFR-1, NFR-3

- [x] C3: The tests
  - Files: `tests/engine/test_untested_not_failing.py` (written in T0; changed since only if a step said why)
  - Change: none to code. Read the file once more against AC-1 to AC-21, AC-25 and AC-26.
  - Tests: `scripts/py -m pytest tests/engine/test_untested_not_failing.py`, then `scripts/py -m pytest tests/test_ownership.py`
  - Done when: both pass; `rtk git status` shows only this file (and `docs/ai/untested-not-failing/`) before the commit
  - Commit: `git add tests/engine/test_untested_not_failing.py`
    message: `D???: tests for a check that did not run (P???)`
  - Covers: AC-1 to AC-21, AC-25, AC-26

- [x] T3: Goldens after, and the hand-over (no commit)
  - Files: `docs/ai/untested-not-failing/implementation.md` (new, the developer's own record; left uncommitted unless the lead asks)
  - Change:
    1. Goldens after:
       ```
       scripts/py -m pytest tests/engine/test_engine_prompts.py tests/engine/test_engine_fn_golden.py > ~/Downloads/sutra-run-blockers-logs/b3_goldens_after.log 2>&1; echo "exit $?" >> ~/Downloads/sutra-run-blockers-logs/b3_goldens_after.log
       ```
       Pass rule: the same failing names and the same error text in `b3_goldens_before.log` and `b3_goldens_after.log` (none in both is the expected case), and `rtk git status` shows no file under `tests/engine/golden/` changed. This settles the three "moderate" rows of the spec's golden table (`template_library`, `prd`, `design_docs`). A difference is a finding: report it; nothing is re-recorded.
    2. AC-25: the diff of the three commits holds no file under `sutra_app/ui/` or `sutra_app/library/`.
    3. Write the two tickets (`ticket-sandbox-cannot-start.md`, `ticket-page-conditions-no-browser.md`, in the shape of `docs/ai/audit-input-cut/ticket-capped-overwrite.md`).
    4. Write `implementation.md` (with the count of FR, NFR and AC and a table of what was cut, merged or added since the first draft): the red and green lists of the three runs of the new file, the two pairs of `diff` proofs, `check_before.txt` against `check_c1.txt` and `check_c2.txt`, the golden comparison, the baselines against the after runs, every deviation from this plan, and what was not verified (no beta install, no live run, no browser test, no `SUTRA_SLOW=1` run, nothing pushed).
  - Done when: the pass rule of 1 holds, or the difference is written down and reported
  - Covers: AC-22, AC-23, AC-24, AC-25; NFR-1, NFR-8

- [ ] T4: The whole gate (run by the lead, not by the developer)
  - Change: none. The lead runs `scripts/gate.sh` in the foreground on the branch and compares it, by failing test name and error text, with a fresh baseline gate of the commit the branch then sits on. A count alone is not a comparison.
  - Known flaky test, not this change's: `tests/ops/test_api_ops.py::test_the_engine_settings_source_is_defaults_then_the_file_then_the_environment` fails when the temp path holds "77".
  - Pass: no failing name on the branch that the baseline does not have, and the same kind of error text for each shared name (`test_every_recorded_vendored_hash_matches_the_file` shows other hash values, because `j2.py` changed).
  - Covers: AC-22, AC-24

- [ ] R (only if the lead says D477 or P59 was taken): renumber
  - Files: every file of C1 and C2 that holds `D477` or `P59`, and nothing in `docs/ai`
  - Change: the new numbers in `scripts/vendor_j2.py` (the `Edit` ids, `PATCH_NOTES` key and the "amended in" sentences), `j2.py` (the comments and docstrings), `tests/engine/test_engine_vendor.py` (range, list, docstring, mark), `docs/DECISIONS.md`, `docs/diagram/decisions.json`; then C2's steps 4 and 5 again for `j2.py` and `VENDORED.md`. Test names hold no number.
  - Done when: the vendor file and the decision tests read as after C2; one commit, `D???: renumbered`

## Existing tests: what changes and what does not

Only one existing test file is edited.

| file | place (anchor) | exact change | why |
|---|---|---|---|
| `tests/engine/test_engine_vendor.py` | the test whose name starts `test_the_patch_table_has_p1_to_p5` | the top number in its name becomes `p59`; its docstring gains "; P59 keeps a check that did not run apart from a failed one, by its cause in the audit (D477)"; `range(1, N)` becomes `range(1, 60)`. If P58 is not in the tree, 58 joins the numbers left out and the docstring says it is another ticket's | the id list is pinned |
| `tests/engine/test_engine_vendor.py` | `marks = {` in `test_a_patch_listed_for_a_file_leaves_its_mark_in_it` | add `"P59": ("j2.py", "def not_run(")` | every listed patch has a mark |

Candidates that were read and stay green with no edit. If one turns red, stop and report; do not edit it.

| test | what it pins | why it stays green |
|---|---|---|
| `tests/engine/test_engine_patches.py`, `test_p30_audit_pass_without_a_passing_check_is_blocked_by_evidence` | the notes "Code ran this item's check (file-exists): ..." and "(none): this item has no runnable check" | both results are `False`: they ran, or there was no check (FR-4) |
| `tests/engine/test_run_blockers.py`, `test_p54_check_gate_table_valid_page` (with `page_row`) | BLOCKED_BY_EVIDENCE for a page whose render check is not available and for a behaviour check stubbed to `pass: None` | the verdict is unchanged; the test does not read the note |
| `tests/engine/test_run_blockers.py`, `test_p54_check_gate_a_raising_check_never_ends_the_run`, `test_p54_check_gate_table_malformed_page`, the other `test_p54_check_*` | PASS_WITH_WARNING for a malformed target | D470's branch comes first and is not touched (FR-5) |
| `tests/engine/test_run_blockers.py`, the tests that use `audited` (for example `test_p54_run_own_check_failing`) | BLOCKED_BY_EVIDENCE and the flow for a test that exits 1 | the rerun ran. `audited` also throws the gate's `mechanical` away, so no entry can reach these audits |
| `tests/engine/test_run_blockers.py`, the tests that use `audit_passes` | Audit's own turn | `_audit_doc` keeps its two arguments; no rerun there returns `None` |
| `tests/engine/test_engine_patches.py`, the line `"J2_SANDBOX_CMD is not set, so nothing was run"` | a real run's result | `real_run` is not changed |
| `tests/engine/test_engine_fn_registry.py`, `test_workable_problems_equal_j2s_workable` and the two after it | `workable_problems` equals `workable` | their audits have no `not_run` key, and the registry mirrors the new lines |
| `tests/orchestrator/test_step_words.py`, `test_the_engines_real_workable_strings_leave_no_id_code_word_or_possessive_slip` | fixed strings in today's line forms | the strings are the test's own; today's forms still exist for rows that failed |
| `tests/engine/legacy/change_test.py` (runs in every gate through `tests/engine/test_engine_legacy.py`) | `_identity_audit` after "finish as it is" | its audit is workable; nothing is unchecked |
| `tests/engine/legacy/j2_flow_test.py` (runs only with `SUTRA_SLOW=1`, through `test_flow_script_fast_passes`) | the condition's evidence starts "J2_SANDBOX_CMD" for a rerun stubbed to `pass: None` without a cause; `workable(...)[0]` starts "render check didn't run"; the list statuses "built but failing", "not built", "unfunded", "failing" for real failures; the builder's "could not run" | the evidence is unchanged (FR-25) and a stub without a cause reads as `check_error` with no file read; the default `workable()` keeps every line; real failures keep their statuses; the builder path is not touched. The file must not be edited at all: its sha256 is pinned in `tests/engine/legacy/EXPECTED.json` |

## After a rebase (onto main with #244, or when main moved again)

| re-check | how |
|---|---|
| the patch id list in `tests/engine/test_engine_vendor.py` | one `range(1, 60)`, one list of numbers left out, the name and docstring say P59, both marks (`"P58"` and `"P59"`) are there |
| the place of P59's own edits | still the last edits of `OTHER_EDITS`, after P58's; a conflict in that tuple is resolved by keeping both, P58's first |
| the order of rows in `VENDORED.md` | never merged by hand: derive again (C2 steps 4 and 5) and copy the script's file. The rows then stand in number order, P58 before P59 |
| the hash cell of the `j2.py` row | comes with that copy: the derived hash |
| the last entry in `docs/diagram/decisions.json` | valid JSON; D476 then D477; one comma between them |
| `docs/DECISIONS.md` | `## D476` before `## D477` |
| `j2.py` | the two proofs of C2 step 4 again against the new base (derived difference equals applied difference); `--check` against a new `check_before.txt` taken from the new base |
| the tests | the five commands of C2 again, compared with baselines taken on the new base |

## Risks

| risk | what to do |
|---|---|
| An anchor is not accepted by the script (exit 2), for example because #244 added the same text | fix the anchor by adding one neighbouring line of J2's own text, never by cutting an earlier patch's text; say so in `implementation.md` |
| An amended earlier text is the anchor of a later edit | exit 2 names it; report it, do not rewrite the later edit |
| `cmp` in T0 shows the repository's `VENDORED.md` is not the script's | stop before C1 and report |
| A new test is green before the fix | T0 handles it; never ship a test that cannot fail |
| An existing test not named above turns red (most likely one that ends a page run whose render check is not available, or one that expects the repeat question on two empty signatures) | stop and report with the test's name and output; this is a design question (spec A-4, FR-16), not a test to edit |
| The goldens differ after the patch | report; no re-record |
| A parallel pytest gives false failures | one process at a time; wait by PID |
| `~/.j2` is not empty after a run | stop and report which command made it |

Rollback: `git revert` C3, C2 and C1, newest first. Audits already written with the key stay valid for the unchanged library, and the older code ignores it.

## Change log

- 2026-12-02 developer, the owner's conditions on the approved plan: T0 step 8 (fail fast: amend the six patches and run the vendor script after the red run and before any new code); the P42 amendment of `_env_install`, `PIP_NO_SUCH_PIN` and `env_bad_pin` in C1 (condition 3); O21 (no playbook) and O22 (the email) in C2 (condition 2); three new tests (AC-27 to AC-29); the rule on `_env_install` in the new test file narrowed to "only with `plan` and `install` both replaced"; the tickets and the requirements table in T3; D???'s text names the accepted limits and changes.
