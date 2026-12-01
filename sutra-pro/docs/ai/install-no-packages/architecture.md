# Architecture: a requirements.txt that names no package starts no install
Task: install-no-packages | Spec: spec.md (Refined) | Base: origin/main b255deb1 | Decision: D472 | Patch: P56

Line numbers are of b255deb1. Paths are under `sutra-pro/`. `j2.py` is `sutra_app/engine/j2.py`; `runenv.py` is `sutra_app/engine/runenv.py`.

## Context

The data flow today, for a built folder with a `requirements.txt`:

| step | what happens | evidence |
|---|---|---|
| 1 | `packages(text)` splits the file into package lines and bad lines; blank lines and comments give neither | runenv.py:102-114 |
| 2 | `plan(folder)` returns None only when the file cannot be read. For any readable file it returns a plan, also with `packages: []` | runenv.py:122-150 |
| 3 | `_env_install` returns early for: no plan, ready, a problem, a hash that failed before. A plan with no package passes all four | j2.py:6370-6372 |
| 4 | `install(plan, ...)` makes the environment and starts pip without looking at `plan["packages"]` | runenv.py:177-212 |
| 5 | `_env_install` writes the `env_install` row and event, then posts "Installed ..." or the failure | j2.py:6375-6388 |
| 6 | While a plan exists and is not ready, the test rerun and the real run are refused | j2.py:764-769, :1000-1002, :1140-1142, :6337-6341 |

A None plan already means "no environment, run with the command's own python" at every caller (spec C-6).

## Approach

`plan` returns None when `packages()` finds no package line and no bad line. Every caller then takes the path it already has for a folder without a `requirements.txt`: no environment, no pip, nothing held back.
`_env_install`, the one writer of `env_install` rows, writes one skip row and event when the plan is None and the file is there.

Why the guard sits in `plan`: all six callers reach the environment through it (table under Interfaces). One guard there fixes the install, the test rerun and the real run together. A guard in `_env_install` alone would stop pip but leave the plan "not ready", so the refusals of step 6 would stay.

Why the row is written in `j2.py`: `runenv.py` is never given the run folder, and every receipt is written by `j2.py` (spec C-7).

## Alternatives considered

| option | why rejected |
|---|---|
| Guard in `install`: return success without pip | The plan stays "not ready" with no record on disk, so the test rerun and the real run are still refused; or an empty environment is made, which breaks FR-2, and "Installed  in ..." is posted with no name (FR-8) |
| Guard in `_env_install` only | Stops pip, but `sandbox_rerun`, `real_run` and `_run_env` still see a plan that is not ready (FR-3, FR-4 fail) |
| A plan with a new key such as `nothing: true` | Every caller would need a new branch (five places in `j2.py`); None already has the wanted meaning at each |
| `runenv.py` alone, no row (no P56) | The owner chose a record (Q-1) |
| A new helper in `runenv.py` that returns the hash of such a file | A second marked difference from J2's file for six lines `j2.py` can hold itself |
| A new state field for "skip already recorded" | `env_why` already keeps one fact per requirements hash for the run and is not read for a None plan (spec C-14) |

## Components

| file | change |
|---|---|
| `sutra_app/engine/runenv.py` | `plan`: one marked `if` after runenv.py:135 that returns None when there is no package and no bad line, before the cached environment is looked up. Module docstring lines 5-7 and 16-17 say so |
| `scripts/vendor_j2.py` | P56: one new edit that adds `_env_skip` before `_real_run_pending`; P42's `_env_install` text amended in place to call it on a None plan (spec C-11); `PATCH_NOTES` gains P56 and one amending sentence on P42 |
| `sutra_app/engine/j2.py` | The same lines, put in by hand exactly as the script derives them (spec C-12): new method before j2.py:6327; `_env_install` at j2.py:6367-6372 |
| `sutra_app/engine/VENDORED.md` | P56 row, P42's note, the shifted line ranges, P56 in the `j2.py` file row, the new hash of `j2.py` |
| `tests/engine/test_engine_patches.py` | The J2 comparison test (:4692-4704) allows D472's block as well as D469's argument |
| `tests/engine/test_engine_vendor.py` | The id list (:169-194) and the marks (:198) know P56 |
| `tests/engine/test_install_no_packages.py` | New: AC-1 to AC-7 and AC-9 |
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | D472 |

Not changed: `install`, `packages`, `bad_lines`, `env_missing`, `_run_env`, `sandbox_rerun`, `real_run`, `sutra_app/library/records.py`, any prompt, any golden file, `prototypes/j2`.

## Data model

No schema and no migration. One new shape of an existing row in `receipts.jsonl` (FR-6):

| key | value for a skip |
|---|---|
| `type` | `"env_install"` |
| `workflow` | the workflow's id |
| `requirements_sha256` | sha256 of the file's bytes |
| `packages` | `[]` |
| `ok` | `true` |
| `exit` | `null` |
| `evidence` | `"requirements.txt names no package: nothing was installed"` |
| `t` | local time, `%Y-%m-%dT%H:%M:%S` |
| `by` | `"code"` |

A skip is told from an install by `exit` null with `packages` empty; no new key is added. The one reader keeps the row as open JSON by its `type` (records.py:353), so it needs no change. Rows written before this fix keep what they have.

## Interfaces

Signatures only.

- `runenv.plan(folder)` — unchanged signature. Returns None when the file cannot be read (as today) or names no package (new). Everything else as today.
- `J2Run._env_install(self, w, cwd) -> str` — unchanged signature and return values. New: on a None plan it calls `_env_skip` and returns `""`.
- `J2Run._env_skip(self, w, cwd) -> None` — new (P56). Reads `requirements.txt` in `cwd`; returns when it cannot be read (no file: nothing to record). Takes its sha256; returns when that hash is in `env_why` or `runenv.packages` finds a package or a bad line. Else stores the evidence sentence in `env_why[hash]`, appends the row and emits the event `env_install` by `code`. Posts nothing.

Callers of the changed functions, and why each is safe:

| function | caller | file:line | why safe |
|---|---|---|---|
| `plan` | `real_run` | j2.py:1000 | `env_missing(None)` is `""` (j2.py:767), so the command runs with its own python, as for a folder with no file |
| `plan` | `sandbox_rerun` | j2.py:1140 | the same |
| `plan` | `_run_env` | j2.py:6337 | returns `(None, "")` at :6338-6339; `_env_stops_real_run` still checks the script's imports (:6350-6356) |
| `plan` | `_env_install` | j2.py:6370 | already returns `""` on None; P56 adds the record before that return |
| `plan` | `_run_tools`, for `bad_lines` | j2.py:11849 | `bad_lines(None)` is `""` (runenv.py:155). A file with a bad line still gets a plan, so it is still refused |
| `plan` | the module's command line | runenv.py:282 | prints `null` for such a folder; a developer tool |
| `install` | `_env_install` | j2.py:6373 | not changed; no longer reached with an empty package list, because that plan is None |
| `install` | two tests, with a plan made by hand | tests/engine/test_sandbox_runtime.py:333, tests/engine/test_engine_patches.py:4725 | not changed; both plans name a package |
| `packages` | `plan` | runenv.py:135 | not changed |
| `_env_install` | `_run_tools` | j2.py:11819, :11853 | return value unchanged (`""` for a skip), so the checks go on |

## Sequence diagrams

```mermaid
sequenceDiagram
    participant T as _run_tools
    participant I as _env_install
    participant P as runenv.plan
    participant S as _env_skip
    participant R as receipts.jsonl
    T->>P: plan(cwd), for bad_lines
    P-->>T: None (no package, no bad line)
    T->>I: _env_install(w, cwd)
    I->>P: plan(cwd)
    P-->>I: None
    I->>S: _env_skip(w, cwd)
    alt file readable, names no package, hash not in env_why
        S->>R: one env_install row (exit null, packages [])
        S->>S: env_why[hash] = evidence; event env_install
    else no file, or already recorded
        S-->>I: nothing written
    end
    I-->>T: ""
    Note over T: the build's checks run; the test rerun and the real run use the command's own python
```

## Cross-cutting

| topic | note |
|---|---|
| Errors | `_env_skip` treats an unreadable file as "no file" (`OSError`), as `plan` does. Writing the row can fail as today's row can; no new handling |
| Logging | One `env_install` event per skip; no chat message (FR-8) |
| Security | Less runs than before: no process, no network, no sandbox settings file. Which lines are refused is unchanged (FR-10) |
| Performance | One file read and hash less work than a venv and pip; `_env_skip` reads the small file once per build attempt |
| Config | None added |
| Backward compatibility | An environment cached for such a file by an older version is left on disk and never used, because the guard comes before the cache lookup (FR-9). Old rows are still valid |
| Prompts and goldens | No prompt text changes. No golden file names `env_install` or `requirements.txt` (searched `tests/engine/golden/`), so none is re-recorded |
| J2 parity | `runenv.py` now differs from J2's file in two marked places; the comparison test allows exactly those |

## Rollout and rollback

It ships with the next beta build and release like any engine change; no flag, no data change. Rollback: revert the three commits (newest first). Skip rows already written stay valid open JSON for the one reader.

## Test strategy

| level | what | where |
|---|---|---|
| Unit and component (new) | AC-1 to AC-7, AC-9 with the `j2env` fake interpreter and fake sandbox, in pytest temp folders | `tests/engine/test_install_no_packages.py` |
| Component (existing, unchanged) | P42, P47, P48, D469 tests and the sandbox runtime tests still pass (AC-8) | `tests/engine/test_engine_patches.py`, `tests/engine/test_sandbox_runtime.py` |
| Records (existing, edited) | J2 comparison allows two marked differences; patch id list and mark know P56; hash of `j2.py` matches (AC-10) | `tests/engine/test_engine_patches.py:4692`, `tests/engine/test_engine_vendor.py` |
| Records (existing, unchanged) | D472 in both decision files; no personal identifier; goldens (AC-10, AC-11) | `tests/test_diagram_decisions.py`, `tests/test_ownership.py`, `tests/engine/test_engine_fn_golden.py` |
| Whole gate | `scripts/gate.sh`, compared by failing test name with the baseline of main | plan.md, last step |

No end-to-end or live test: the fix has no page and no model call.

## Traceability

| requirement | component | test |
|---|---|---|
| FR-1 | `plan` guard (uses `packages` unchanged) | AC-1 |
| FR-2 | `plan` guard | AC-1 |
| FR-3 | `plan` guard; `real_run`, `sandbox_rerun` unchanged | AC-2, AC-3 |
| FR-4 | `plan` guard; `_run_env` unchanged | AC-3 |
| FR-5 | `_env_install` | AC-1 |
| FR-6 | `_env_skip` | AC-4 |
| FR-7 | `_env_skip`, `env_why` | AC-4 |
| FR-8 | `_env_skip` posts nothing | AC-5 |
| FR-9 | `plan` guard before the cache lookup | AC-9 |
| FR-10 | `plan` guard needs "no bad line" | AC-6 |
| FR-11 | nothing changed on that path | AC-7, AC-8 |
| FR-12 | `packages` unchanged | AC-7 |
| FR-13 | `plan` otherwise unchanged | AC-8 |
| NFR-1 | no prompt edit | AC-11 |
| NFR-2 | D472 in `DECISIONS.md` and `decisions.json` | AC-10 (`tests/test_diagram_decisions.py`) |
| NFR-3 | P56 in `vendor_j2.py`, `j2.py`, `VENDORED.md` | AC-10 (`tests/engine/test_engine_vendor.py`); plan.md C2 checks |
| NFR-4 | marked block in `plan`; docstring | AC-10 (`test_p42_runenv_is_j2s_module_below_its_docstring`, `test_d452_the_real_run_texts_promise_no_question_and_no_dry_run`) |
| NFR-5 | all changed files | AC-10 (`tests/test_ownership.py`) |
| NFR-6 | the new test file | AC-12 |

## Decisions

- D-1 (recorded as D472). Decision: `plan` returns None for a `requirements.txt` that names no package, and `_env_install` leaves one `env_install` row and event saying nothing was installed (P56). Context: a comments-only file got an environment and a pip start; when that failed, the test rerun and the real run were refused. Consequences: such a build behaves as one without the file; `runenv.py` has a second marked difference from J2's file; `j2.py` gains P56.
- D-2. Decision: the row is written by a new `_env_skip` in `j2.py`, which reads the file itself and asks `runenv.packages`. Context: `runenv.py` has no run folder; a None plan carries no hash. Consequences: `runenv.py` changes by two lines only; the meaning of "names no package" still has one definition, `packages()`.
- D-3. Decision: "once per run" is kept in `env_why`. Context: it is the existing per-hash memory and is not read for a None plan. Consequences: no new state; a follow-up run may write the row again (FR-7 says so).
- D-4. Decision: P56 is one edit of its own plus an amendment of P42's text in place. Context: `vendor_j2.py` lets no edit split an earlier one, and `_env_install` is inside a P42 edit; a patch with no edit of its own cannot be listed for `j2.py` (spec C-11, C-13). Consequences: P42's note names the amendment, as it does for P48.
- D-5. Decision: the new tests are a file of their own. Context: files are staged by name and the tests must exist before the fix. Consequences: fixtures are imported from `test_engine_patches`, as `test_agent_docs.py` does.

## Risks

| risk | how likely | what limits it |
|---|---|---|
| The anchor chosen for the new P56 edit (`def _real_run_pending`) is not free in the script's eyes | low: it occurs once at the pin and nowhere in `vendor_j2.py` | plan.md C2 runs the script into a temp folder first; exit 2 names the anchor |
| `VENDORED.md` in the repository does not match what the script derives today, so its rows cannot be copied over | unknown: not run in this stage | plan.md C2 compares first and stops if the patch table differs |
| A merge with `fix/run-blockers` conflicts on the id list in `test_engine_vendor.py:191`, on `VENDORED.md` line ranges and on the `j2.py` hash | high if both land | whoever merges second re-derives ranges and hash by the same steps |
| With the fake pip, some new tests may pass before the fix, so they do not show the bug | medium for AC-2 | plan.md T0 sees the red list first and tightens any test that is green too early |
| J2's own `j2_runenv.py` keeps the bug | certain | out of scope (AGENTS.md "Stay in `sutra-pro/`"); D472's known limits say so |
