# Spec: Audit is told what it did not receive
Status: Refined   |   Task: audit-input-cut   |   Date: 2026-12-02   |   Decision: D???   |   Patch: P???

Inputs: the owner's report of bug B1, stage 1's `impact.md` (section B1, written in the task `sutra-pro-pulse-run-bugs` at the older commit b255deb1), the code at 70908c5a on the branch `fix/audit-input-cut`. Paths are under `sutra-pro/`. `j2.py` means `sutra_app/engine/j2.py` (vendored: every change to it is a numbered patch in `scripts/vendor_j2.py`). The decision number and the patch number are written `D???` and `P???` everywhere: real numbers are taken at push time. Every line number below was read at 70908c5a.

## Problem

When a run's output is a folder or a document, Audit's prompt holds the folder's whole text cut at 150,000 characters. Nothing says so: the prompt has no note, the chat has no warning, no event and no record is written, and the rest is never sent. Audit then judges files it never received, or reports them as not received, and wrong verdicts follow.

Evidence, quoted from `impact.md` section B1 only (the `read` field of `audits.json` in three beta runs):

| run | audit | what Audit said it read |
|---|---|---|
| R2 `j2-20261201-061907-2f03` | v14 | "test_gmail_reader.py (about 490 lines received) is cut off at test_stuck_worker_keeps_what_it_got. Not received: triage.py, triage_rules.md, test_pulse.py" |
| R2 | v15 to v17 | cut in research.md, then gmail_reader.py |
| R3 `j2-20261201-092252-e18f` | v19 | "pulse.py sections 1 to 5 in full and section 6 up to the start of _place ... where the text stops" |
| R3 | v17, v19 | `test_pulse.py` was not received at all |
| R1 `j2-20261130-130553-3649` | v9 to v11 | scan.py / runs.py cut |

No `events.jsonl` of the three runs holds a truncation event (impact.md: 0 hits for "may be lost", "may be wrong", "150,000").

Two side effects recorded there. R2's fix workflows created `aa_triage_evidence.md`, holding all of `triage.py`, so that it sorts first in Audit's text. R2 v14 filed F-9 as BLOCKED_BY_EVIDENCE only because `triage.py` was not received, and that started a chain of fix workflows.

## Goals

- A cut of Audit's input is never silent: the prompt, the chat, the events and a run file all say what was cut and what was not received, by file name and size.
- Audit never gets half a file when the whole file could have been sent.
- Audit is told, in code's own words, to judge only what it received, so a file it did not receive is not filed as a fault of the build.
- When not everything fits, the files the charter's item checks name are the ones sent first.
- A run whose folder is under the limit behaves exactly as today, byte for byte.

## Non-goals

- Sending the rest in further model calls and merging verdicts (option B below; the owner's choice).
- A larger limit (option C below; the owner's choice). `SITE_LIMIT` stays 150,000.
- `_audit_site` (a page's audit) and the two builder prompts cut at the same limit. See "Scope of the sibling cuts".
- Which files belong in Audit's text at all (generated files, data, notes). No rule about file names or words is added.
- Passing an item Audit could not judge. Nothing is passed unseen.
- Bugs B2 to B13 of `impact.md`.
- Any change to `prototypes/j2` (AGENTS.md "Stay in `sutra-pro/`").

## User scenarios

| # | scenario | today | after |
|---|---|---|---|
| S-1 | a folder of 60,000 characters is audited | whole text sent | unchanged, the same prompt byte for byte |
| S-2 | a folder of 260,000 characters: `a.md` 100,000, `b.py` 80,000, `c.py` 80,000, `d.py` 300; no item check names a file | `a.md` whole, the first part of `b.py`, nothing of `c.py` or `d.py`, no word about it | `a.md` and `d.py` whole, then the first part of `b.py` marked as cut, `c.py` named as not received; one chat warning, one event, one record row |
| S-2b | S-2's folder; an item's check is `file-exists` on `c.py` | as S-2: `c.py` is never sent | `c.py` and `d.py` whole, then the first part of `a.md` marked as cut, `b.py` named as not received |
| S-3 | an item's evidence is in `c.py` of S-2 | Audit guesses, or files a finding that reads as a fault of the build | the prompt tells Audit that `c.py` was not received, to file the item BLOCKED_BY_EVIDENCE, to file no NEEDS_REVISION about it, and to say so in `read`. Code stores Audit's finding as it is |
| S-4 | an old document chain's one markdown file is over the limit | cut silently | cut at the same place; the prompt, the chat, an event and a row give kept and total characters |
| S-5 | a page is audited | chat warning, then the cut | unchanged |

## Current behaviour

| # | behaviour | evidence |
|---|---|---|
| C-1 | `SITE_LIMIT = 150_000` characters; `INPUT_LIMIT` is 20,000 by default (`J2_INPUT_LIMIT`) | j2.py:153, :154 |
| C-2 | `_turn_audit` takes the newest entry of `self.sites` and calls `_audit_doc` when `self.doc or self.folder`, else `_audit_site` | j2.py:14515, :14518-14522 |
| C-3 | `_audit_doc` ends its prompt with a label line and `doc[:SITE_LIMIT]`. No length test, no note, no event, no record. One model call, `max_tokens=1600` | j2.py:14768-14770 |
| C-4 | The label says "(every file in its folder, each after a --- path --- line)" for a folder, "(markdown)" for a document | j2.py:14769 |
| C-5 | Audit must say what it read in `read`; an empty `read` is an `invalid_move` event. `read` is stored on the audit row and shown on the page as "Audit read: ..." | j2.py:14744, :14771-14773; sutra_app/ui/pages/j2_ui.html:867 |
| C-6 | `_out_text` returns the main file when the form has one and it exists; else every file of the output folder: folders that start with a dot are skipped, folders and files are walked in sorted order, each file is `--- <relative path> ---` plus its text, a file that is not UTF-8 text is one line ending "(not text)", all joined by newlines into one string | j2.py:12169-12185 |
| C-7 | `_main_file` is None when the form's file holds `*`. Both folder forms (`agent`, `notes`) declare `"file": "{name}/*"`, so every folder run takes the every-file branch | j2.py:12164-12167; sutra_app/engine/j2_types.py:443; sutra_app/engine/artifacts/types.json:46, :64 |
| C-8 | On the tools path the builder's result is published as `_out_text()`, appended to `self.sites`. Audit's text is that stored string, not a fresh read of the folder | j2.py:12310-12311 (also :12277-12278), :12193, :14515 |
| C-9 | Code's own checks read the full text, not the cut one: the necessary conditions and the item-check gate | j2.py:14726, :14525 |
| C-10 | The offline mock of `_audit_doc` reads the full `doc` too, so a mock run's verdicts do not show the cut; only the prompt does | j2.py:14729-14743 |
| C-11 | An item Audit files no finding for becomes BLOCKED_BY_EVIDENCE by code; a PASS with no evidence too. Audit's role file says "Use `BLOCKED_BY_EVIDENCE` when evidence is absent; do not guess." | j2.py:14466-14475; sutra_app/engine/agents/j2/audit.md:38 |
| C-12 | `_audit_site` posts a chat warning when the page is over the limit ("Audit sees only the first 150,000, so findings about the end of the file may be wrong."), then cuts. No prompt note, no event, no record | j2.py:14606-14608, :14662 |
| C-13 | A non-silent cut exists for builder inputs: `_capped` cuts at `INPUT_LIMIT`, appends "(cut at N of M characters...)" to the text, adds a row `{call, workflow, input, kept, chars}` to `input_cuts.json` and an `input_cut` event | j2.py:12003-12013 |
| C-14 | `llm.can_read_files()` always returns False in this product, so "read the rest at <path>" is never offered. Audit's call passes no tools | sutra_app/engine/llm.py:106-109; j2.py:14744, :14770 |
| C-15 | Two builder prompts cut at `SITE_LIMIT` with no note in the prompt: `_page_context` and `_doc_prompt`. Both are called from `_build_workflow`, whose loop posts a chat warning first | j2.py:12735, :13588; callers :11824, :11797; warning :11720-11722 |
| C-16 | `self.doc` is true for a type whose form has a section template (the `document` form); `self.folder` for a form whose `output` is `folder` | j2.py:4516, :4518; types.json:25-27 |
| C-17 | Since D472 no new run builds a document type: a start-page choice of one is dropped, the plan's product is the run output, and the documents a brief names are files inside the product. A brief that asks only for writing builds the stock `documents` type, a `notes` folder | j2.py:5898-5901, :5908-5909, :5992-5993, :6018; types.json:62-64; docs/DECISIONS.md:3384 |
| C-18 | `input_cuts.json` is a known run file of open rows (`run_file.list`): a row with new keys is accepted | sutra_app/library/records.py:337-338, :429 |
| C-19 | An `audits.json` row and each finding in it are closed records: an unknown key is refused (`extra="forbid"`). A note is at most 2,000 characters | sutra_app/library/base.py:65; sutra_app/library/evaluation.py:51, :84-100, :163-181; records.py:328-330 |
| C-20 | No edit in `scripts/vendor_j2.py` holds any text of `_audit_doc`, of `_out_text`'s body or of `_capped` (searched for `_audit_doc`, `doc[:SITE_LIMIT]`, `FACTS FROM THE BRIEF AND THE REQUESTER`: no hit). Two calls of `_out_text()` in `_run_tools` sit inside an earlier patch's text | scripts/vendor_j2.py:3533, :3542 |

### Has B1's reach changed since stage 1? Yes, it is wider.

Before D472 a brief that named a document started a document chain: one markdown file per stage (`self.doc`), usually far under the limit. Since D472 (C-17) every new run that is not a page is a folder run (`agent` or `notes`), and the named documents are now files in that same folder. So for new runs `_audit_doc` is reached through `self.folder` only, each such run sends every file of the folder (C-6, C-7), and the folder holds more text than before. The `self.doc` path stays for follow-ups of old chains (docs/DECISIONS.md:3385).

The three runs of the evidence were folder runs for the audits quoted (file names such as `pulse.py`, `scan.py`).

### Corrections to the brief and to stage 1

| # | said | code at 70908c5a |
|---|---|---|
| 1 | `_turn_audit` at ":14513 area" | `def _turn_audit` is j2.py:14511; the branch is :14518-14522 |
| 2 | impact.md gives `_audit_doc`'s cut at :14266 and `_out_text` at :11721-11737 (b255deb1) | :14770 and :12169-12185 |
| 3 | "golden files that hold the audit prompt" | no golden holds prompt text. Each prompt golden holds, per call, 12 hex characters of the sha256 of the system text and of the prompt (scripts/record_engine_golden.py:99-101, :187). See "Prompts and goldens" |
| 4 | "the loop at :11720 warns before them" | confirmed for both builder slices (C-15) |

## Options

Every option needs option A as its base: under any limit, and under any number of parts, a cut can still happen and must be said.

| option | what | extra model calls | size | cost | risk |
|---|---|---|---|---|---|
| A | Say what was cut: a note in the prompt, a chat warning, an event, a record row | 0 | S | none per run | Audit still cannot judge what it did not get |
| A+ (chosen by the owner, 2026-12-02) | A, plus whole files instead of a cut in the middle of one, plus the item checks' target files first when over the limit | 0 | S | none per run | as A; see "Known limit of A+" |
| B | Audit reads the rest in further calls and code merges the verdicts | one more Audit call for every further 150,000 characters, on every audit of the run (the runs of the evidence reached v19) | M | each extra call carries up to 150,000 characters of input; dollars not measured | the dollar gate (D467) is asked before every call, so a run can stop between two parts and code must define a half-read audit; an item whose evidence spans two parts; the rubric judged per part; a merge rule for two verdicts on one item |
| C | A larger limit for Audit's input alone | 0 more calls, more input on every Audit call | S on top of A | not measured | the largest prompt the provider's command line accepts is not verified; the builder prompts share `SITE_LIMIT` today, so Audit needs its own number |

Chosen: A+ (the owner, 2026-12-02; B and C are decided later from the `input_cuts.json` rows, Q-1). Reasons:

1. It removes the silent part of the bug in every run, with no new model call, so D467's dollar gate is untouched.
2. Whole files cost no call and remove the half-file findings of the evidence (R2 v14, R3 v19).
3. It records, for every cut, the folder's total size and each file left out (FR-8). That is the number the owner needs to choose between B and C. Today no run file holds it.
4. B and C both sit on top of it unchanged.

### Known limit of A+

A real run that writes files into the built folder (for example Python's `__pycache__` when the sandbox is off) changes the folder after its version was published, so a later audit of that same version takes the fallback; the row records it as `mode: "fallback"`. How often a run audits a version again after its real run, and the sandboxed case, were not measured (review R1-2).

An item whose evidence is in a file Audit did not receive stays not judged. It does not pass, so the run does not end "Done:" on it, and Adaptation may still answer by changing the folder (the `aa_triage_evidence.md` move). A+ makes that state visible and correctly named, and sends the item checks' files first, which helps only an item whose check names its file. Only B or C lets Audit read every file. This is the case for the owner to pick B or C next (Q-1).

### File order (the owner's answer to Q-2, 2026-12-02)

Today's order is by path (C-6), which is what dropped `test_pulse.py` and `triage.py`. The owner chose: when the text is over the limit, the files that the charter's item checks name go first, then the rest, each group in today's order. A run under the limit is unchanged byte for byte (FR-1). No word is read: only the `target` field of an item check, which Identity sets and code validates (D433, D470; `target_ok`, j2.py:1494-1522).

How an item check holds a file name, read in the code:

| fact | evidence |
|---|---|
| `goal["item_checks"]` maps an item's text to `{type, target, expect}`; no other key is kept, so a check has no `file` key | j2.py:12378-12379 |
| Two types have a target that is a file's path inside the output folder: `file-exists` and `test-passed` | j2.py:1485-1486 (`TARGET_NEEDS`) |
| `target_ok` accepts such a target only as a non-empty string that is not absolute and does not start with `..`; for `test-passed` a list is read as its first entry, the same reading the runner uses | j2.py:1507-1511, :12541 |
| A `file-exists` target that is a list of one string is recorded as that string when the charter is taken; a longer list fails `target_ok` | j2.py:1526, :1535-1536, :12381-12385 |
| The targets of the other types are a heading, a fact, a text to count, an id or class, steps, or nothing (`real-run`, `render-check`) | j2.py:1481-1491 |

The rule that follows is FR-16. Whether the item checks of the three runs named the dropped files was not verified, so how often this order would have sent `test_pulse.py` or `triage.py` is not known.

## Scope of the sibling cuts

| cut | in scope | why |
|---|---|---|
| `_audit_doc` (j2.py:14770) | yes | the bug |
| `_audit_site` (j2.py:14662) | no | it already warns in the chat (C-12); a page is one file, so file names and whole files do not apply. Its missing prompt note, event and row are a follow-up. The architect may propose to cover them if the same code does it with no branch of its own; that needs the owner's yes because it adds text to a second prompt |
| `_page_context`, `_doc_prompt` (j2.py:12735, :13588) | no | builder prompts, already warned in the chat (C-15); a different reader and a different fix |

## Functional requirements

Terms. "The limit" is `SITE_LIMIT`, 150,000 characters. "The full text" is the stored version `_audit_doc` is given (C-8). "Audit's text" is the part of the full text that is sent; it follows the label line of C-4 and, in a cut call, the note of FR-5. "A file's block" is its `--- path ---` line and its text as `_out_text` writes them (C-6). A file's "characters" are its block's characters, so the numbers add up to the full text less the newlines between blocks. "Today's order" is the order of C-6. "A cut call" is an `_audit_doc` call whose full text is over the limit. FR-2 to FR-9, FR-16 and FR-17 are option A+. FR-10 to FR-12 were removed on 2026-12-02 (see "Possible follow-up"); their numbers are not reused.

- FR-1. When the full text is at or under the limit, the prompt, the reply format, the chat, the events and the run files are exactly as today.
- FR-2. Folder, over the limit: files are taken in this order: first the item-check files of FR-16, then every other file, each group in today's order. A file whose block fits whole in the room left (with the newline that joins it to the block before) is sent whole. A file whose block does not fit is left out, and the files after it are still tried.
- FR-3. Folder, over the limit: the room left after FR-2 goes to the first text file left out, in FR-2's order: its `--- path ---` line and the first characters of its text, when the room holds that line and at least one character of the text. That file is "cut"; every other file left out is "not received". A file that is not text keeps its one line and is never cut. Audit's text is the whole files in FR-2's order, then the cut file's part, joined by newlines as today.
- FR-4. Audit's text is never longer than the limit. The note of FR-5 is not counted in it.
- FR-5. In a cut call the prompt holds a note before Audit's text. It gives the limit, the total characters and the number of files sent whole. It names every cut file as path, characters sent and characters in all, and every file not received as path and characters. The list of names ends at 200 files (the cut one counted) or at 8,000 characters of the not-received entries (their names and sizes with the separators between them), whichever comes first; it then says `+N more files`, where N is the number of files not named.
- FR-6. The same note tells Audit: judge only what was received; for an item that cannot be judged without a listed file, file BLOCKED_BY_EVIDENCE; file no NEEDS_REVISION about text that was not received; say in `read` what was not received. The reply format is today's in every call.
- FR-7. One main file (a document, C-16), over the limit: the text is cut at the limit as today. The note gives characters sent and characters in all, and FR-6's sentences. FR-8 and FR-9 apply with no file names: `mode` is `"fallback"`, `files` is 0, `cut` and `not_received` are empty.
- FR-8. Each cut call appends one row to `input_cuts.json` with these keys: `call` (the number of the Audit call), `function` (`"audit"`), `version` (the version audited), `mode` (`"packed"` when whole files were packed from the folder walk, FR-2 and FR-3; `"fallback"` for the plain first 150,000 characters, FR-7 and FR-17), `input` (the output folder's path relative to the run folder, or the main file's name), `kept` (characters sent), `chars` (characters in all), `files` (number sent whole), `cut` (`[{file, kept, chars}]`), `not_received` (`[{file, chars}]`). Paths in the row use forward slashes. No row carries file text. Rows that `_capped` writes keep their keys and get no `mode`. Rows already in the run's `input_cuts.json` stay (a file that does not hold a list counts as no rows), also when the run was reopened from its folder since they were written.
- FR-9. Each cut call writes one `input_cut` event and posts one system chat message with `warning=True`. Both give the version, the characters in all, the limit, and how many files were cut and not received. The chat message names at most 10 of them and then says `+N more files` in the same form.
- FR-13. No verdict is changed by this work. `pass`, `all_pass`, the tally line and `workable` are computed as today from Audit's verdicts.
- FR-14. Code's own checks still read the full text (C-9).
- FR-15. `_audit_site`, `_page_context` and `_doc_prompt` make the same prompts, warnings and records as today.
- FR-16. The item-check files. For each done-when item of this audit, its check in `goal["item_checks"]` gives a file name only when its type is `file-exists` or `test-passed` and `target_ok` accepts it. The name is the `target`; for `test-passed` a list gives its first entry (the runner's own reading). The name is normalised (`os.path.normpath`, forward slashes) and compared, whole and exactly, with the paths of the folder's files relative to the output folder. A name that matches no file of the folder is ignored, with no event. Two checks that name one file count once. Among themselves the item-check files keep today's order. No other field and no word of an item, a check's label or the brief is read. A charter without `item_checks`, or whose `item_checks` is not a mapping, has none, and FR-2 is then today's order.
- FR-17. The file names and sizes come from code's own list of the folder's files, made with the rules of C-6 when the audit starts (K-5). When that list does not rebuild the full text exactly (the folder changed after the version was published, or the form has a main file), no file is named: the full text is cut at the limit as in FR-7, and the note, the row (with `mode` `"fallback"`), the event and the warning are FR-7's. All four are written on this path, as in a packed call.

## Non-functional requirements

- NFR-1. No new model call: one `audit` call per audit turn, cut or not. Check: a test counts the `audit` rows of `calls.jsonl`.
- NFR-2. `SITE_LIMIT` is 150,000 and `INPUT_LIMIT` is unchanged. Check: a test reads both.
- NFR-3. Prompts (D249). The patch changes Audit's prompt only in a cut call, and never its reply format. Its note in `VENDORED.md` says "prompt-changing per D249, only when Audit's input is over the limit, which no golden scenario reaches". No golden is re-recorded. Check: `tests/engine/test_engine_prompts.py` and `tests/engine/test_engine_fn_golden.py` give the same results as on 70908c5a with no file of `tests/engine/golden/` changed.
- NFR-4. `j2.py` changes only as patch P??? in `scripts/vendor_j2.py`, with the same text in `j2.py` and a P??? row in `sutra_app/engine/VENDORED.md` (D13). The patch id list of `tests/engine/test_engine_vendor.py:195` gains the id, and the patch has its mark in the file. `vendor_j2.py --check` names the same files before and after.
- NFR-5. One decision, D???, has a `## D??? — ...` section in `docs/DECISIONS.md` and an entry in `docs/diagram/decisions.json`. Check: `tests/test_diagram_decisions.py`.
- NFR-6. Removed on 2026-12-02 with FR-10 to FR-12: `sutra_app/library/evaluation.py` is not changed. Check: `rtk git diff --stat` names no file under `sutra_app/library/`.
- NFR-7. No owner name, login or absolute home path in any changed file. Check: `tests/test_ownership.py`.
- NFR-8. The new tests use made-up runs in pytest temp folders and the mock model. No network, no real run folder, no mail or chat service, no file under `~/.sutra-pro` or `~/.sutra-pro-beta`.

## Prompts and goldens

| file | holds | touched by this work |
|---|---|---|
| `tests/engine/golden/prompts_prd.json` | 1 `audit` call, a document run (`J2_OUTPUT=prd`), through `_audit_doc` | no: the PRD is under the limit (FR-1) |
| `tests/engine/golden/prompts_design_docs.json` | 6 `audit` calls, documents, through `_audit_doc` | no (FR-1) |
| `prompts_brewlab_fixes0.json`, `prompts_brewlab_fixes1.json`, `prompts_template_library.json` (3 each), `prompts_realization.json`, `prompts_agent_answer.json` (1 each) | website runs, through `_audit_site` | no (FR-15) |
| `fn_atoms_brewlab.json`, `run_events.jsonl` | a website run's atoms and events (tests/engine/test_engine_fn_golden.py:1-11) | no |

The counts are `["audit"` rows counted in each file. The recorders are `scripts/record_engine_golden.py` and `scripts/record_fn_golden.py`. The design puts no sentence into a prompt that is sent when nothing is cut: the role file `agents/j2/audit.md` and the reply format are not changed (architecture.md D-4). So no golden is re-recorded.

D470 records that the `prd` and `design_docs` goldens "were red before this change and are as they were" (docs/DECISIONS.md:3366). Whether they are green at 70908c5a was not checked, so NFR-3 says "the same results as on 70908c5a", and AC-1 proves FR-1 directly.

## Acceptance criteria

The new tests sit in a file of their own, `tests/engine/test_audit_input_cut.py`. They import `FT`, `j2ft`, `sort_run` and `mock_mode` from `test_engine_patches` (:1301, :1305-1312, :1315-1327, :92-95), as `tests/engine/test_plan_runs_documents.py:7` does, and no other fixture of that file (see plan.md "Rules": the fixture-order fault R1-1). `sort_run` gives a folder run of the `agent` form in a temp folder. The prompt and the reply format are read from the arguments of the run's own `call`, wrapped as `calls_of` wraps it (tests/engine/test_engine_patches.py:3294-3297). `_audit_doc` runs the folder's necessary conditions first, one of which reruns a test file (j2.py:14726, :14684-14690): the tests replace `_conditions`.

The made-up folder "F-big" holds `a.md` of 100,000 characters, `b.py` of 80,000, `c.py` of 80,000 and `d.py` of 300. "F-small" holds two files of 300 characters. Each folder is published as the run's newest version (the stored text is `_out_text()` of the folder) unless a row says otherwise. A size in a "Then" cell is the file's block (its path line plus its text, see "Terms").

| # | Given | When | Then | maps to | on 70908c5a |
|---|---|---|---|---|---|
| AC-1 | F-small; once with no item checks and once with a `file-exists` check on its second file | `_audit_doc` runs | the prompt ends with the label line and the whole stored text, the same in both cases; it holds no note; the reply format equals the one of a cut call (AC-3); no warning, no `input_cut` event, no `input_cuts.json`, and no `input_cuts` attribute on the run object | FR-1 | passes |
| AC-2 | F-big, no item check names a file | `_audit_doc` runs | Audit's text is the whole blocks of `a.md` and `d.py`, then the `--- b.py ---` line with the first part of `b.py` and not its last character; it holds no `--- c.py ---` line; it is at most 150,000 characters | FR-2, FR-3, FR-4 | fails: no `d.py` in the prompt |
| AC-3 | F-big | `_audit_doc` runs | between the label line and Audit's text the prompt names `b.py` with the characters sent and its block's size, `c.py` with its block's size, the total and the limit, says that 2 files are whole, and holds `BLOCKED_BY_EVIDENCE`, `NEEDS_REVISION` and the word `read` in the sentences of FR-6; the reply format is byte for byte the format of AC-1's call | FR-5, FR-6, NFR-3 | fails: the failing-first test. The prompt has no word about a cut |
| AC-4 | F-big; `input_cuts.json` already holds one builder row (`_capped`'s keys) written before this run object was made | `_audit_doc` runs twice | `input_cuts.json` holds the builder row and two new rows; each new row has exactly the keys of FR-8, `function` `"audit"`, `mode` `"packed"`, `chars` equal to the full text's length, `kept` equal to the length of Audit's text, `files` 2, `cut` naming `b.py`, `not_received` naming `c.py`; the record gate accepts the file (`check_record`, as tests/library/test_lib_records.py:544) | FR-8 | fails: no new row |
| AC-5 | F-big | `_audit_doc` runs | one `input_cut` event and one system message with `warning` set; both hold the version, the total and the limit; the message names `b.py` and `c.py` | FR-9 | fails |
| AC-6 | a folder of one file of 149,000 characters and, after it in path order, 14 files of 2,000 | `_audit_doc` runs | the first of the 14 is cut and 13 are not received; the chat message names 10 files and then says `+4 more files` | FR-3, FR-9 | fails |
| AC-8 | F-big; the model's reply (a replaced `call`) files item 1 as BLOCKED_BY_EVIDENCE and item 2 as PASS with evidence | `_turn_audit` runs | the stored rows, `all_pass` and the tally line equal the ones the same reply gives when the test raises the limit above the folder's size, so that nothing is cut; no row and no finding has a key the uncut run's rows do not have; the record gate accepts `audits.json` | FR-13, NFR-6 | passes |
| AC-9 | a document run (a `j2ft.J2Run` with an old chain's type set by `_apply_output`) whose one file is 160,000 characters | `_audit_doc` runs | Audit's text is the first 150,000 characters; the note gives 150,000 and 160,000 and FR-6's sentences; one row with `mode` `"fallback"`, `files` 0 and empty `cut` and `not_received`, one event, one warning | FR-7 | fails |
| AC-10 | F-big with three items, each with a `file-exists` check: on `a.md`, on `b.py` and on `c.py` (so `c.py` is not received in this call) | `_turn_audit` runs with a reply that passes the item of `c.py` | the item's check passes, as today: code's check reads the folder, not Audit's text | FR-14 | passes |
| AC-11 | F-big | `_turn_audit` runs | `calls.jsonl` gains exactly one `audit` row | NFR-1 | passes |
| AC-12 | a page of 160,000 characters | `_audit_site` runs | the chat warning is today's sentence (C-12); no `input_cut` event and no `input_cuts.json`. For `_page_context` and `_doc_prompt`: the derived difference of `j2.py` (plan.md, the patch step) holds no line of `_audit_site`, `_page_context` or `_doc_prompt` | FR-15 | passes |
| AC-13 | the changed tree | `tests/test_diagram_decisions.py`, `tests/test_ownership.py`, `tests/engine/test_engine_vendor.py`, `tests/engine/test_engine_prompts.py`, `tests/engine/test_engine_fn_golden.py`, `tests/library/` run with no golden file and no file under `sutra_app/library/` changed | the same results as on 70908c5a, and the vendor tests list the patch and find its mark; `SITE_LIMIT` is 150,000 | NFR-2 to NFR-7 | n/a |
| AC-14 | the new test file | read | every run is in a pytest temp folder with the mock model; no network; no real run folder | NFR-8 | n/a |
| AC-15 | F-big; item checks: `file-exists` on `c.py`, `test-passed` on the list `["b.py"]`, a second `file-exists` on `c.py`, `file-exists` on `zz.py` (no such file), `facts-present` on the text `a.md`, `file-exists` on `../a.md`, `file-exists` on the number 5, `test-passed` on an empty list (`target_ok` refuses the last three) | `_audit_doc` runs | Audit's text is the whole blocks of `b.py` and `d.py`, then the first part of `c.py`; `a.md` is not received; the row's `cut` names `c.py` and `not_received` names `a.md`; no event names `zz.py` | FR-2, FR-3, FR-16 | fails |
| AC-16 | F-big published; then one file of the folder is changed on disk, with no new version | `_audit_doc` runs | Audit's text is the first 150,000 characters of the stored text; the note names no file and gives 150,000 and the total; the row has `mode` `"fallback"`, `files` 0 and empty `cut` and `not_received` | FR-17 | fails: no note, no row |
| AC-17 | the packing helper alone, with made-up blocks | it packs | a block that fits exactly to the limit is whole; a file that is not text and does not fit is not received and never cut, and the next text file is the cut one; when the room left cannot hold a path line and one character, no file is cut; the text is never over the limit | FR-2, FR-3, FR-4 | fails: no helper |
| AC-18 | the fallback path, twice: (a) AC-16's changed folder, (b) AC-9's document | `_audit_doc` runs | in each case all four are written: the prompt holds the plain-cut note ("NOT ALL OF IT IS BELOW", the total and the limit, FR-6's sentences) before the first 150,000 characters; `input_cuts.json` gains exactly one row and it has `mode` `"fallback"`; exactly one `input_cut` event; exactly one system message with `warning` set, giving the version, the total and the limit | FR-7, FR-8, FR-9, FR-17 | fails: none of the four |
| AC-19 | a folder of one file of 149,000 characters and, after it in path order, 260 files of 2,000 | `_audit_doc` runs | the first of the 260 is cut and 259 are not received; the note names 200 files in all (the cut one and 199 not received) and its list ends `+60 more files`; the row still names all 259 | FR-5 | fails |
| AC-20 | the same with 100 files of 2,000 characters whose names are 197 characters long | `_audit_doc` runs | the listed entries of the `Not received:` line are at most 8,000 characters, one more entry would pass 8,000, fewer than 99 are named, and the line ends `+N more files` with N the 99 less the ones named; the note is under 9,000 characters; the row still names all 99 | FR-5 | fails |
| AC-21 | F-big; once `goal["item_checks"]` is a list, once `input_cuts.json` holds an object | `_audit_text` runs | no error; the packing is the one of no item checks (`b.py` cut, `c.py` not received); the file is then a list of exactly the new row; one event, one warning | FR-8, FR-16 | fails |

20 criteria (AC-7 was removed on 2026-12-02; its number is not reused). AC-2 to AC-6, AC-9 and AC-15 to AC-18 are expected to fail on 70908c5a and pass after. AC-3 is the one to write first.

### Nearby tests and fixtures

| file | what is there |
|---|---|
| `tests/engine/test_engine_patches.py` | one block of tests per patch; `fresh_j2` (:53), `mock_mode` (:92-95), `make_run` (:98-104), `j2ft` and `sort_run` (:1305-1327), `calls_of` (:3294) |
| `tests/engine/test_run_blockers.py` | `folder_run` (:855-880): a folder charter with item checks and files; `audited` (:841); `audit_passes` (:1278-1285) replaces `_audit_doc` and runs `_turn_audit` |
| `tests/engine/test_plan_runs_documents.py` | `make_run_ft` (:113); an `agent` folder run that writes a named document inside the folder (:252-272) |
| `tests/engine/legacy/j2_flow_test.py` | the only test that calls `_audit_doc` itself and reads its prompt (`run_blockers_batch1`, :2450-2469); `_capped`'s block (:5568-5636). It runs only with `SUTRA_SLOW=1`. Not to be edited for this work |
| `tests/library/test_lib_records.py` | `input_cuts.json` in the record gate (:291, :544-547) |

## Constraints

| # | constraint | source |
|---|---|---|
| K-1 | Every change to `j2.py` is a numbered patch in `scripts/vendor_j2.py`, the same text in `j2.py`, and a row in `VENDORED.md`. `_audit_doc` is in no earlier patch's text (C-20), so the patch owns its edit | VENDORED.md:5; docs/ai/install-no-packages/spec.md C-11, C-12 |
| K-2 | A patch that changes a prompt says so in its `VENDORED.md` note; goldens are re-recorded only by their recorders, on purpose, never to pass | docs/DECISIONS.md:1766-1768 |
| K-3 | A decision gets a section in `docs/DECISIONS.md` and an entry in `docs/diagram/decisions.json`. Numbers are written `D???` and `P???` until push | AGENTS.md:58-59 |
| K-4 | No keyword rule: code reads no word of Audit's `read`, evidence or note, and no word of an item or the brief to order the files. The order uses only the validated `target` field of an item check (FR-16) | docs/DECISIONS.md:3362, :3368 (D470), D433 |
| K-5 | The list of files and their sizes comes from code's own packing, never from reading `--- path ---` lines back out of the joined text: a built file may hold such a line | C-6, C-8 |
| K-6 | Removed on 2026-12-02 with FR-10 to FR-12: no key is added to an `audits.json` row or a finding, so the closed records of C-19 are not touched | the owner's answer to Q-7 |
| K-7 | Scope is `sutra-pro/` only. Never `prototypes/j2`. No owner name, login or absolute home path in any file | AGENTS.md:54-57 |
| K-8 | D467's dollar gate is unchanged: no call is added (NFR-1) | docs/DECISIONS.md:3318-3331 |
| K-9 | Do not run `scripts/live_smoke.py`; the gate runs in the foreground before a push | AGENTS.md:60-61 |

## Assumptions

- A-1. The limit counts characters of Audit's text only, as today; the note is extra (FR-4). The note's list of names is bounded twice (FR-5: 200 files, 8,000 characters), so the note stays under about 9,000 characters beside the 150,000. Before the character bound a note of 900 long names measured 45,755 characters (review R1-6).
- A-2. `input_cuts.json` is the record for Audit's cut too, with `function: "audit"` to tell its rows from a builder's. No new run file.
- A-3. The event is written by code, with the type `input_cut` that `_capped` already uses.
- A-4. A cut file's part is useful to Audit when it is marked as a part (R3 v19 judged from a part). So room left is filled (FR-3) instead of left empty.
- A-5. `prototypes/j2` has the same cut and is its owner's to fix.

## Open questions

Answered by the owner on 2026-12-02:

- Q-1. B or C after A+? Answer: neither now. Decide later from the `input_cuts.json` rows (FR-8).
- Q-2. File order when over the limit? Answer: changed from the draft's default. The item checks' target files first, then the rest by path; under the limit nothing changes. Now FR-2, FR-3, FR-16, AC-15.
- Q-3. Should code turn a verdict into BLOCKED_BY_EVIDENCE? Answer: no. Code changes no verdict (FR-13).
- Q-4. `_audit_site` in this patch? Answer: no (FR-15).
- Q-7 (asked at the review of the draft). The `not_received` field on a finding? Answer: dropped. See "Possible follow-up".

Answered by the solution-architect on 2026-12-02:

- Q-5. Does the page need to show `not_received`? No longer a question: the field is dropped. The page shows Audit's `read` as today (C-5), and the chat shows the warning of FR-9.

Open:

- Q-6 (owner of the numbers; a check before the merge). Which D and P numbers are free at push time? Suggested default: `git fetch origin` just before the push and take the next free ones everywhere.
- Q-8 (owner; does not block the design). `D???` and `P???` cannot be written as they are in four files that code reads: `scripts/vendor_j2.py` turns a patch id into a number (`_pnum`, vendor_j2.py:5544-5545), `tests/engine/test_engine_vendor.py:194-195` reads ids as `P` plus digits, and `tests/test_diagram_decisions.py:16`, `:47` read ids as `D` plus digits. With the question marks the vendor script stops and three tests fail, so no step would leave the build green. Suggested default (used by plan.md): the working numbers D476 and P58, the next after D474 and P57 at 70908c5a, in the files of the change; `D???` and `P???` in `docs/ai/audit-input-cut/` and in every commit message; one last renumber commit at push time if either number was taken.

## Possible follow-up

- A `not_received` field on a finding (the draft's FR-10 to FR-12, NFR-6, AC-7, K-6): Audit would list, per finding, the files it needed and did not receive; code would keep only names from its own list and put a sentence of its own in front of the finding's note. It needs one optional field on the library's closed finding record (`sutra_app/library/evaluation.py`, C-19). Dropped by the owner on 2026-12-02. The rows of FR-8 will show whether it is worth it.
- Option B or C (Q-1).
- The prompt note, event and row for `_audit_site` (Q-4).

## Not verified

- No test, gate or `vendor_j2.py --check` was run: a full gate was running in another worktree. Which criteria are red on 70908c5a is expected from reading the code, not seen. The failing-first test (AC-3) was not run.
- Whether the `prd` and `design_docs` prompt goldens are green at 70908c5a.
- The size in characters of the three runs' folders, and which files filled them. The run files were not opened; every quote is from `impact.md`.
- Whether the item checks of those runs named the files that were dropped ("File order").
- The largest prompt the provider accepts in one call, and the dollars of one more Audit call (options B and C).
- For a page product, `_out_text` returns the main file only (j2.py:12172-12174), so documents written beside a page are not in Audit's text at all. Seen in the code, not followed further; out of scope.
- Which earlier patch holds scripts/vendor_j2.py:3533 and :3542.
- That the fixtures named under "Acceptance criteria" need no change to build F-big; they were read, not run.

## Change log

- 2026-12-02: first draft.
- 2026-12-02 solution-architect: Status set to Refined. The owner approved the spec with answers to Q-1 to Q-4 and Q-7; they are recorded under "Open questions".
- 2026-12-02 solution-architect: Q-2 changed the file order. When the text is over the limit the item checks' target files go first. Changed for it: the goals, S-2 (and the new S-2b), the options table, "File order" (now with the facts read in the code), FR-2, FR-3, K-4, AC-2, AC-6; added FR-16 (which targets are file names, a target that names no file, a list, duplicates, the order among them) and AC-15.
- 2026-12-02 solution-architect: Q-7 dropped the `not_received` finding field. Removed FR-10 to FR-12, AC-7 and the `not_received` part of FR-6; NFR-6 and K-6 now say that the library's records are not changed; S-3, the goals, the options table, NFR-3, AC-1, AC-3 and AC-9 no longer name the field or a changed reply format. AC-8 is kept for FR-13 with a run of its own. The numbers of removed items are not reused. Added "Possible follow-up".
- 2026-12-02 solution-architect: added FR-17 and AC-16. Why: Audit's text is a stored string (C-8) and the file list must come from code's own packing (K-5), so the list is made by a fresh walk of the folder, which can differ from the stored text. Then no file is named and the cut is the plain one.
- 2026-12-02 solution-architect: tightened for testing. "Terms" defines the full text, a file's characters (its block's) and today's order; FR-3 says when no file is cut and the order inside Audit's text; FR-7 says what the row holds for a document; FR-8 says that earlier rows stay, because `_capped` keeps its rows only in memory and a reopened run would write over the file (j2.py:12010-12011; no other line reads `input_cuts.json`); AC-4 tests it; AC-12 is split into a test for `_audit_site` and a check of the derived difference for the two builder prompts, which the patch does not touch; AC-17 tests the packing helper's edges. The tests read the prompt from the arguments of `call`, not from `calls.jsonl`. 16 criteria.
- 2026-12-02 solution-architect: answered Q-5 (no longer a question). Added Q-8: the placeholders `D???` and `P???` cannot stand in the four files code reads; the default is the working numbers D476 and P58 there.
- 2026-12-02 developer, on the owner's approval of the plan: every row that Audit's cut writes has a `mode` key, `"packed"` or `"fallback"` (FR-7, FR-8, FR-17, AC-4, AC-9, AC-16); rows of `_capped` get none. Added AC-18: on the fallback path the prompt note, the row, the event and the chat warning are all written, for a changed folder and for a document. 17 criteria. The working numbers D476 and P58 were confirmed free on every origin branch by the lead (Q-6, Q-8). `_capped`'s overwrite of earlier rows in a reopened run is not fixed here: `ticket-capped-overwrite.md`.
- 2026-12-02 developer, review round 1 (the owner approved the fix-up): FR-5's list of names is bounded by characters too (8,000) and the count of the rest has one form, `+N more files`, in the note and in the chat (the earlier `and N more` is gone; FR-9, AC-6). Added AC-19 (the 200 cap), AC-20 (the character cap), AC-21 (an `item_checks` that is not a mapping and an `input_cuts.json` that is not a list do not raise; FR-8, FR-16). AC-1 also checks the run object; AC-15 has two more targets `target_ok` refuses. "Known limit of A+" names the real run that writes into the built folder. A-1 gives the note's bound. 20 criteria.
