# Architecture: Audit is told what it did not receive
Task: audit-input-cut | Spec: spec.md (Refined) | Base: origin/main 70908c5a | Decision: D??? | Patch: P???

Line numbers are of 70908c5a. Paths are under `sutra-pro/`. `j2.py` is `sutra_app/engine/j2.py`. `D???` and `P???` are written D476 and P58 in the files that code reads (D-7).

## Context

How Audit gets a folder's text today:

| step | what happens | evidence |
|---|---|---|
| 1 | The builder's turn ends; code reads the folder into one string (`_out_text`) and stores it as a new version in `self.sites` | j2.py:12169-12185, :12310-12311, :12193 |
| 2 | `_turn_audit` takes the newest stored string and gives it to `_audit_doc` | j2.py:14515, :14519 |
| 3 | `_audit_doc` runs code's conditions on the full string, then ends the prompt with a label line and `doc[:SITE_LIMIT]` | j2.py:14726, :14768-14770 |
| 4 | Code's item checks run on the folder and the full string | j2.py:14525, :12524-12546 |

Step 3 is the bug: the slice says nothing, cuts a file in the middle and drops every file after it.

What exists and is reused:

| thing | where | used for |
|---|---|---|
| the event type `input_cut` and the run file `input_cuts.json` (open rows) | j2.py:12009-12012; sutra_app/library/records.py:337-338, :429 | the record of a cut (FR-8, FR-9) |
| a system chat message with `warning=True` | j2.py:14606-14608 | the chat warning (FR-9) |
| `target_ok` | j2.py:1494-1522 | which item-check targets are file names (FR-16) |
| `_read(d, name, default)` | j2.py:3891 | the rows already in `input_cuts.json` (FR-8) |
| `_out_rel`, `_main_file`, `_out_dir` | j2.py:12160-12167, :12125 | the row's `input` |

Three facts that shaped the design:

1. The stored string has no file list, and a built file may itself hold a `--- path ---` line (spec K-5). So the list must be made again from the folder.
2. `self.input_cuts` is made on first use and never read back from the file (j2.py:12010; no other line of the engine, the host or the page names `input_cuts`). A run opened again from its folder would write over earlier rows.
3. The vendor script lets no edit split an earlier one, and `return "\n".join(out)` occurs three times in `j2.py`, so the edit of `_out_text` must carry its whole walk as its anchor.

## Approach

One walk of the folder, `_out_files`, gives the list of blocks; `_out_text` joins it, so the stored string and the list come from the same code. When the stored string is over the limit, `_audit_text` makes the list again, checks that it rebuilds the stored string exactly, and hands it to the pure helper `pack_files`, which returns the text to send, the cut file and the files not received. `_audit_text` then writes the row, the event and the chat warning and returns the note plus the text. `_audit_doc` changes in one expression: `doc[:SITE_LIMIT]` becomes `self._audit_text(doc, crit)`.

Under the limit `_audit_text` returns `doc` before it does anything else, so nothing changes (FR-1).

A document, or a folder whose list does not rebuild the stored string, takes the plain cut: the first 150,000 characters, with the same note, row, event and warning but no file names (FR-7, FR-17).

## Alternatives considered

| option | why rejected |
|---|---|
| Read the file list back out of the stored string by its `--- path ---` lines | A built file may hold such a line (spec K-5). No parsing of the joined text |
| Keep the list beside each stored version when it is published (`self.site_files`) | New run state that must be saved, loaded on reopen and kept in step at four publishing places (j2.py:12277-12278, :12310-12311 and the document paths). The walk at audit time needs none of it; its one risk is covered by the exact comparison |
| A second walk written beside `_out_text`, leaving `_out_text` untouched | Two copies of the walk rules that can drift. One walk used by both cannot. The price is that `_out_text` runs through new code in every run; its text is the same join of the same blocks, and every folder test of the suite reads it |
| Sort the item-check files by a ranking of the items, or read the items' words for file names | The owner's rule is the validated `target` field only (spec K-4, FR-16) |
| A sentence in the role file `agents/j2/audit.md` or in the reply format | Sent in every call: breaks FR-1, changes every audit digest and needs a re-record (spec "Prompts and goldens") |
| A new run file or a new event type | `input_cuts.json` and `input_cut` exist and accept the row (spec C-13, C-18) |

## Components

| file | change |
|---|---|
| `scripts/vendor_j2.py` | P58: two edits to `j2.py` and one `PATCH_NOTES` entry; the comment on `Edit.patch` (:74) |
| `sutra_app/engine/j2.py` | the same text by hand: `_out_text` joins `_out_files`; new `_out_files`, `pack_files`, `_audit_text` between `_out_text` and `_publish_out` (:12185-12187); the last prompt line of `_audit_doc` (:14770) |
| `sutra_app/engine/VENDORED.md` | the P58 row, the shifted line ranges, P58 in the `j2.py` file row with the script's hash |
| `tests/engine/test_engine_vendor.py` | the id list and its test name (:169-195), the mark (:200) |
| `tests/engine/test_audit_input_cut.py` | new: AC-1 to AC-6, AC-8 to AC-12, AC-15 to AC-21 |
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | D476 |

Not changed: `_capped`, `_audit_site`, `_page_context`, `_doc_prompt`, `_turn_audit`, `_item_check_gate`, `_conditions`, the mock inside `_audit_doc`, the reply format, `SITE_LIMIT`, `agents/j2/audit.md`, `sutra_app/library/`, the page, every golden file, `prototypes/j2`.

## Data model

No schema and no migration. One new shape of row in the open list `input_cuts.json` (FR-8):

| key | value |
|---|---|
| `call` | `self.calls + 1`, the number the Audit call is about to get (as `_capped`, j2.py:12009) |
| `function` | `"audit"` |
| `version` | `len(self.sites)` |
| `mode` | `"packed"` when `pack_files` made the text; `"fallback"` for the plain cut (a document, or a folder whose walk does not rebuild the stored text) |
| `input` | `self._out_rel()` for a folder; for a document `self._main_file()`, or `self._out_rel()` when it has none |
| `kept` | the length of the text sent |
| `chars` | `len(doc)` |
| `files` | the number of files sent whole; 0 in a plain cut |
| `cut` | `[{file, kept, chars}]`, at most one entry; `[]` in a plain cut |
| `not_received` | `[{file, chars}]` in packing order; `[]` in a plain cut |

`file` is the path relative to the output folder with forward slashes. `chars` of a file is its block's length. A builder's row keeps its five keys (`call`, `workflow`, `input`, `kept`, `chars`) and gets no `mode`; a reader tells the two apart by `function`.

## Interfaces

All three are methods of `J2Run`, placed between `_out_text` and `_publish_out`.

```
def _out_files(self):
    """[(path, block, is_text)] of every file of the output folder, in the order and by the rules _out_text had."""

@staticmethod
def pack_files(files, limit, first=()):
    """-> (text, cut, missing)"""

def _audit_text(self, doc, crit):
    """-> the end of Audit's prompt: doc when it fits, else the note and the text to send."""
```

`_out_files`. The walk that is in `_out_text` today, moved: folders that start with a dot are skipped, folders and files in sorted order. `path` is `os.path.relpath(p, d)` as today. `block` is `--- <path> ---`, a newline and the text, or `--- <path> --- (not text)` for a file that cannot be read as UTF-8; `is_text` says which. `_out_text` keeps its main-file branch and ends `return "\n".join(b for _, b, _ in self._out_files())`.

`pack_files` is pure: no `self`, no file, no clock. It is a static method only so that the patch needs no third anchor in the vendored file (D-5).

| rule | detail |
|---|---|
| names | a file's name is its `path` with `os.sep` replaced by `/` |
| order | the files whose name is in `first`, then the others; each group in the order given (a stable partition) |
| whole | going through that order: a block is sent when the text so far, a joining newline if a block is already sent, and the block stay within `limit`; else the file is left out and the next is tried |
| cut | the first left-out file with `is_text` is the candidate. `room` is `limit` less the text so far less one joining newline if a block is sent. It is cut when `room > len(path) + 9` (the path line `--- <path> ---` and its newline are `len(path) + 9` characters, counted from the path, not found in the text); its part is `block[:room]`. Otherwise no file is cut. No later file is tried |
| text | the sent blocks in packing order, then the cut part, joined by `"\n"` |
| cut | `[{"file": name, "kept": len(part), "chars": len(block)}]` or `[]` |
| missing | `[{"file": name, "chars": len(block)}]` for every other left-out file, in packing order |

`_audit_text(doc, crit)`:

1. `if len(doc) <= SITE_LIMIT: return doc`. Nothing else happens (FR-1).
2. `files = self._out_files() if self.folder else []`. When `files` is not empty and `"\n".join` of their blocks equals `doc`, pack: `first` is the set of item-check names (below), and `text, cut, missing = self.pack_files(files, SITE_LIMIT, first)`. Otherwise the plain cut: `text, cut, missing = doc[:SITE_LIMIT], [], []` and no file count. The row's `mode` is `"packed"` in the first case and `"fallback"` in the second; steps 4 to 6 run in both.
3. Item-check names (FR-16): for each `c` in `crit`, `k = checks.get(c)` where `checks` is `(self.goal or {}).get("item_checks")` when that is a dict, else `k` is None (no file goes first; review R1-3); when `k` is a dict, `k.get("type")` is `file-exists` or `test-passed`, and `target_ok(k)` is true, take `k["target"]`, or its first entry when it is a list, and add `os.path.normpath(...)` with `os.sep` replaced by `/`. Nothing else of the check is read. A name that is no file's name simply matches nothing in `pack_files`.
4. The row of "Data model" is appended and saved. Before the first append, when the object has no `input_cuts` yet: the file is read with `_read`; a list is taken as `self.input_cuts`, anything else counts as no earlier rows (review R1-3), so earlier rows stay (FR-8).
5. `self._event("code", "input_cut", <event text>)` and `self.post("system", <warning text>, warning=True)`.
6. `return note + text`.

The texts, in code's own words. `N` is `len(self.sites)`, numbers are written with thousands separators as `_capped` writes them, `<label>` is `self.out['label']`.

Note, packed (it follows the label line, which ends with a newline):

```
NOT ALL OF IT IS BELOW (said by code): v<N> is <chars> characters and you get at most <limit>. <files> file(s) are below whole.
Cut, only its first part is below: <file> (<kept> of <chars> characters)
Not received: <file> (<chars> characters); <file> (<chars> characters); +<n> more files
Judge only what you received. For an item you cannot judge without a file listed here, file BLOCKED_BY_EVIDENCE. File no NEEDS_REVISION about text you did not receive. Say in read what you did not receive.
<blank line>
```

The "Cut" line is left out when no file is cut, the "Not received" line when none is missing. The two lines together name at most 200 files, the cut one first, and the entries of the "Not received" line (with the `; ` between them) are at most 8,000 characters; whichever bound comes first ends the list, and then `+<n> more files` gives the number of files not named. The number 8,000 stands in `_audit_text`'s own helper; there is no setting for it.

Note, plain cut:

```
NOT ALL OF IT IS BELOW (said by code): v<N> is <chars> characters and you get only the first <limit>.
Judge only what you received. For an item you cannot judge without the rest, file BLOCKED_BY_EVIDENCE. File no NEEDS_REVISION about text you did not receive. Say in read what you did not receive.
<blank line>
```

Event: `audit of v<N>: <kept> of <chars> characters sent (limit <limit>); <a> file(s) cut, <b> not received`.

Chat warning, packed: `Warning: <label> v<N> is <chars> characters and Audit gets at most <limit>. <a> file(s) cut, <b> not received: <names>. Audit is told so; items that need them stay not judged.` `<names>` is the cut file and then the missing ones, at most 10 (and the same 8,000 characters), then `+<n> more files`: one form in the note and in the chat.

Chat warning, plain cut: `Warning: <label> v<N> is <chars> characters. Audit gets only the first <limit> and is told so; items that need the rest stay not judged.`

The call in `_audit_doc`, the only changed line of that method:

```
before:  + doc[:SITE_LIMIT], mock, max_tokens=1600)
after:   + self._audit_text(doc, crit), mock, max_tokens=1600)      # P58 (D476)
```

It is an argument of `self.call`, so it runs once per Audit call, before the call counts itself (j2.py:14744; `self.calls += 1` is inside `call`, j2.py:4997), in mock mode too.

## Sequence diagrams

```mermaid
sequenceDiagram
    participant T as _turn_audit
    participant D as _audit_doc
    participant A as _audit_text
    participant F as _out_files
    participant P as pack_files
    participant R as run files and chat
    participant M as model
    T->>D: newest stored text, done-when items
    D->>D: _conditions(full text)
    D->>A: doc, crit
    alt len(doc) <= SITE_LIMIT
        A-->>D: doc
    else over the limit
        A->>F: walk the folder
        F-->>A: [(path, block, is_text)]
        alt the blocks rebuild doc exactly
            A->>P: files, SITE_LIMIT, item-check names
            P-->>A: text, cut, missing
        else a document, or the folder changed
            A->>A: text = doc[:SITE_LIMIT]
        end
        A->>R: row in input_cuts.json, input_cut event, chat warning
        A-->>D: note + text
    end
    D->>M: one audit call
    M-->>D: reply
    D-->>T: reply, extra
    T->>T: _item_check_gate on the folder and the full text
```

## Cross-cutting

| topic | decision |
|---|---|
| errors | `_out_files` keeps today's handling: a file that cannot be read is one "(not text)" line. A folder that changed between the publish and the audit is not an error: the comparison fails and the plain cut is used. `target_ok` reads the check alone and is given only dicts |
| logging | one `input_cut` event per cut call, agent `code`; no file text in the event, the row or the chat |
| security | no new path is opened: the walk is the one `_out_text` does today, inside the output folder. An item check's target is only compared with names from the walk; it is never joined to a path or opened here. No secret and no file text goes into a record |
| performance | under the limit: no extra work but one length test. Over it: one more walk and read of the folder per Audit call, and one string comparison of the folder's size |
| config | none. `SITE_LIMIT` stays 150,000; no new environment variable |
| prompts (D249) | the prompt changes only in a cut call. The reply format, the role file and every call under the limit are byte for byte the same, so no golden is re-recorded (D-4) |
| backward compatibility | old runs load as before. A reader of `input_cuts.json` that knows only builder rows meets rows with other keys; no code reads the file today |
| the dollar gate (D467) | no call is added. If the gate stops the Audit call after `_audit_text` ran, the row, event and warning of that attempt are already written; a later attempt writes them again. Accepted (Risks) |

## Rollout and rollback

Rollout: the engine ships with the app; nothing is switched on. The first sign in a real run is a `Warning:` line in the chat and a row in `input_cuts.json`.

Rollback: `git revert` the commits, newest first. Rows already written stay valid open JSON. No data to undo.

## Test strategy

| level | what | where |
|---|---|---|
| unit | `pack_files` alone with made-up blocks: order, exact fit, a file that is not text, no room for a path line, the limit never passed (AC-17) | `tests/engine/test_audit_input_cut.py` |
| integration | `_audit_doc` on made-up folder runs in the mock model: the prompt's end, the note, the row, the event, the warning, the item-check order, the changed folder, the document, all four signs of a cut on the fallback path (AC-1 to AC-6, AC-9, AC-15, AC-16, AC-18); `_turn_audit` for verdicts, code's checks and the call count (AC-8, AC-10, AC-11); `_audit_site` unchanged (AC-12) | the same file |
| regression | the vendor tests, the prompt goldens, the function goldens, the record gate, the decision and ownership tests (AC-13) | existing files |
| whole gate | `scripts/gate.sh` against main's baseline by failing name and error text | the lead, last plan step |

No end-to-end run with a real model: the brief forbids `scripts/live_smoke.py`, and the mock model shows the prompt.

## Traceability

| requirement | component | test |
|---|---|---|
| FR-1 | `_audit_text` step 1; `_out_text` joins the same blocks | AC-1; the folder tests of the suite; the prompt goldens |
| FR-2 | `pack_files` order and whole rules | AC-2, AC-15, AC-17 |
| FR-3 | `pack_files` cut rule | AC-2, AC-6, AC-17 |
| FR-4 | `pack_files` limit; the plain cut's slice | AC-2, AC-17, AC-9 |
| FR-5 | the packed note and its two bounds | AC-3, AC-19, AC-20 |
| FR-6 | the note's last line; the reply format untouched | AC-3 |
| FR-7 | the plain cut | AC-9, AC-18 |
| FR-8 | the row with its `mode`; `_read` before the first append | AC-4, AC-18 |
| FR-9 | the event and the warning | AC-5, AC-6, AC-18 |
| FR-13 | no line of `_turn_audit` or the gates changes | AC-8 |
| FR-14 | `_conditions` and `_item_check_gate` still get the full text | AC-10 |
| FR-15 | no edit touches the three functions | AC-12 |
| FR-16 | `_audit_text` step 3 | AC-15, AC-1 |
| FR-17 | the comparison in `_audit_text` step 2 | AC-16, AC-18 |
| NFR-1 | one `self.call` in `_audit_doc`, as today | AC-11 |
| NFR-2 | no edit to either constant | AC-13 |
| NFR-3 | D-4 | AC-1, AC-3, AC-13 |
| NFR-4 | P58 in the script, the file, the record and the vendor test | AC-13 |
| NFR-5 | D476 in both decision files | AC-13 |
| NFR-6 | nothing under `sutra_app/library/` changes | AC-8, AC-13 |
| NFR-7 | no name or home path in any changed file | AC-13 |
| NFR-8 | made-up runs, the mock model | AC-14 |

FR-10 to FR-12 were removed from the spec and have no row.

## Decisions

D-1. The file list is made by a fresh walk at audit time and must rebuild the stored text exactly.
- Context: Audit's text is a stored string (spec C-8); the list may not be parsed out of it (K-5).
- Consequences: no new run state. When the folder changed after the publish, no file is named and the cut is the plain one, which is still said in the prompt, the chat, the event and the row. How often that happens in real runs is not known; the rows show it (`mode` `"fallback"` on a folder run).

D-2. One walk: `_out_text` joins `_out_files`.
- Context: two copies of the walk rules would drift.
- Consequences: every folder run's `_out_text` goes through the moved code. The output must be the same string; the existing folder tests and AC-1 guard it.

D-3. The item-check files are the valid `file-exists` and `test-passed` targets that are a file of the folder, in today's order among themselves, before all other files; only over the limit.
- Context: the owner's answer to Q-2; `TARGET_NEEDS` and `target_ok` (j2.py:1485-1486, :1507-1511).
- Consequences: a target that names no file, a folder, an absolute path or a path with `..` is ignored without an event. A check of another type never moves a file. An item whose check names no file gains nothing from the order.

D-4. The note is in the prompt only in a cut call; the reply format and the role file do not change.
- Context: FR-1, D249, the owner's "no golden re-record".
- Consequences: Audit learns the rule only when it applies. The patch note says "prompt-changing per D249, only when Audit's input is over the limit, which no golden scenario reaches".

D-5. `pack_files` is a static method of `J2Run`, not a module function.
- Context: each new place in the vendored file is one more anchor that must be free of every earlier edit; the three new methods share one edit.
- Consequences: tests call it as `J2Run.pack_files(...)`. It differs from the module-level helpers nearby (`target_ok`); accepted for one anchor less.

D-6. The new code reads `input_cuts.json` before its first append; `_capped` is not changed.
- Context: fact 2 of "Context". Audits happen late in a run, often after it was opened again.
- Consequences: Audit's rows never write over builder rows. A builder cut in a reopened run that comes before any Audit cut still writes over the file; that is `_capped`'s fault, outside this patch, and a follow-up (`ticket-capped-overwrite.md`; the owner's decision of 2026-12-02).

D-7. Working numbers D476 and P58 in the files code reads.
- Context: `_pnum` turns a patch id into a number (scripts/vendor_j2.py:5544-5545); the vendor test and the decision test read ids as a letter plus digits (tests/engine/test_engine_vendor.py:194-195, tests/test_diagram_decisions.py:16, :47). `P???` stops the script and fails the tests (spec Q-8).
- Consequences: the documents of this task and the commit messages say `D???` and `P???`. If either number is taken at push time, one renumber commit replaces it in the places plan.md lists.

D-8. A file's size in every note and row is its block's length.
- Context: the limit is counted on blocks, so only block sizes add up to what was sent.
- Consequences: a size is a few characters more than the file's own (the path line).

## Risks

| risk | likelihood | what limits it |
|---|---|---|
| The moved walk gives a different string than today in some case | low | the same statements in the same order; the folder tests; AC-1 |
| The folder often differs from the stored text at audit time, so most cuts are plain | not known | the cut is still said everywhere; rows with `mode` `"fallback"` on a folder run show it; then keep the list at publish time (the rejected alternative) |
| Audit ignores the note | medium | the same words are in its role file for absent evidence (spec C-11); the chat warning and the row do not depend on Audit |
| The item-check order pushes out a file Audit needs for another item | medium | it is named as not received; the owner chose the order |
| An anchor is held by an earlier edit, or the pinned J2 text differs from the vendored lines | low | spec C-20; the script stops with exit 2 and names the edit |
| The dollar gate stops the call after the row was written | low | one extra row and warning per stopped attempt; nothing is lost |
| D476 or P58 is taken before the push | medium | the renumber commit (D-7) |

Not verified in this stage (no test, gate or vendor script was run): that the two anchors occur once in J2's file at the pin; that `calls` is raised inside `call` after the arguments are built (read at j2.py:4997, not run); that the `agent` form's rubric lets `_audit_doc` build its format in a made-up run; that `_apply_output` still sets a document type on a `j2ft` run after D472; the colours of the new tests on 70908c5a.
