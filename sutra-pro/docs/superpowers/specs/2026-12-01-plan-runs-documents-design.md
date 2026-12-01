# Documents come from the judged plan, and every workflow output is an artifact in the library (step 1 of 2)

Date: 2026-12-01. Branch: `plan-runs-documents`, cut from `origin/main` 50f5e292.

Evidence:
- Two run traces from the owner: the 27 Nov Pulse run (`Adaptation Run.pdf`, run `j2-20261127-012343-724e`) and the 1 Dec Pulse run (`Pulse Run Planning Trace.md`, run `j2-20261201-061907-2f03`).
- A code map of where the document stage lives: `2026-12-01-plan-runs-documents-map.md`, next to this file.
- A builder review of the first draft, whose findings are folded in below.

## 1. Intent

Adaptation plans every run through two lenses:
- the **certainty lens**: five signals give a zone;
- the **realization lens**: factors, then stages from `stages.json`, then workflows under each stage, each with its own zone, done-test and `inputs_from`.

A separate judge scores the plan, and Adaptation revises any workflow below 0.80. **That judged plan is the work.** The engine runs its workflows one for one, and each workflow writes the output it names. Some outputs are planning documents (rules, a design, research, a PRD if the brief asks for one). Others are builders writing code.

The 1 Dec run did exactly this:
- It was an app run. The 14 judged workflows became W-1 to W-14.
- The planning workflows wrote `pulse_app/research.md`, `access_rules.md`, `triage_rules.md` and `design.md`.
- The build workflows wrote `pulse_app/triage.py` and the rest.
- Everything sits in the one product folder.

The 27 Nov run did not, because the brief asked for documents:
- The judged plan (22 workflows) was dropped. Only the list of deliverable types crossed over.
- Code then ran a fixed chain: documents, then sends, then pages (`j2.py:5911`).
- Each document was re-planned from its template's sections, without the lenses (`stage_goal` `j2.py:3331`, `doc_plan_data` `j2.py:3447`).
- `_realization_applies` (`j2.py:8793`) excludes document runs: `not self.doc`.

**The owner's direction:**
1. Remove every hardcoding of PRD, HLD, LLD and the document stage. Whatever Adaptation plans is what runs.
2. Documents are files inside the product folder.
3. Every workflow's output is also an artifact, stored as an artifact in the library, which every team can see.

**Next phase, out of scope here:** logic that makes a template on the fly for each workflow. When a workflow writes something like a PRD and no template exists, the engine works out what that output should contain. This step leaves one clean place for it to plug in (§5.5), and a library of artifacts it can learn from (§5.7).

## 2. Goals, non-goals, anti-goals

**Goals**
1. A brief that asks for documents runs the judged plan's workflows, exactly like the 1 Dec app run.
2. A document the brief asks for is a file inside the product folder, written by the plan workflow that names it (for example `pulse_agent/prd.md` from a `product` workflow). It is never a stage with a template-driven charter.
3. The plan names the deliverables for each brief, each with a one-line why. Documents the brief asks for are named too, as files with a why, and code checks that a judged workflow writes each one.
4. Nothing in the planner's or the judge's prompts steers toward PRD, HLD, LLD or "one section per workflow".
5. Every workflow output whose checks pass is recorded as its own artifact (workflow, stage, zone, file, sha256, version), in the run's `artifacts.json` and in the shared library.
6. Old run folders built with the document chain stay viewable, and a follow-up on them still works.

**Non-goals (this step)**
- Deleting the document-chain code, the prd/hld/lld/agent_* types and templates, `rates_prd`, the document conditions, or the views, UI and tests built on them. That is step 2.
- Making templates on the fly (the next phase).
- Reusing stored artifacts in a later run. This step stores and lists them; the next phase reads them.
- More than one product per run. If the plan names a website and an agent, only the first is built, now with a visible note.
- Changing how a website (page) or agent (folder) is built, beyond this reroute.

**Anti-goals: these would make it a failure even if it technically works**
- The planner still produces a `prd_write`, then `hld_write`, then `lld_write` chain shaped by the old types, because a prompt, a shipped type or a **local** type still pushes it there. The beta's `operating_design` is one such local type.
- A documents-only brief silently builds nothing, or builds a website nobody asked for.
- A website or agent run that asks for no document behaves differently, or its prompts change.
- An old document-chain run can no longer be opened or followed up.
- A secret (a token, a key file, `.env`) is copied into the shared library.

## 3. Constraints

**Vendored code (D13).** `j2.py`, `j2_realization.py`, `j2_types.py`, `j2_artifacts.py`, `agents/j2/*`, `artifacts/types.json`, `templates/` and `conditions/` are vendored.
- Every change is a numbered patch in `scripts/vendor_j2.py`. Code changes are `Edit("P56", file, old, new)`; a data file is changed by the edits a patch names for it (D452).
- `sutra_app/engine/VENDORED.md` is regenerated, and `tests/engine/test_engine_vendor.py` checks it.
- New logic that does not have to live in J2's files goes in a Sutra-owned module (as `runlist.py` and `runenv.py` do), called through a short patched hook.

**Numbers.** Take the next free patch and decision numbers after fetching. Today that is P56 and D472. The decision is recorded as `## D472 — ...` in `docs/DECISIONS.md`, plus an entry in `docs/diagram/decisions.json`.

**`sutra-pro/AGENTS.md` loop:**
- branch from `origin/main`;
- targeted `pytest` while working;
- `scripts/gate.sh` in the foreground before pushing;
- install the beta (`scripts/py scripts/install_app.py beta`);
- push, then land on `main` after `sutra-pro-ci` is green;
- no release unless the owner says so.

**Prompt goldens** (`tests/engine/golden/prompts_*.json`) are byte-exact. A prompt this step changes is re-recorded with `scripts/record_engine_golden.py`, and the diff is reviewed. Prompts of runs that ask for no document must not change, except for the stage and judge wording edits in §5.1.

**Offline (mock) runs must still work.** The legacy flow script `tests/engine/legacy/j2_flow_test.py` is pinned by sha256 in `legacy/EXPECTED.json`. Its blocks that assert the old behaviour are updated to the new behaviour and re-pinned (§6). They are not marked as known failures.

**Tools.** Builder tools are on by default in the live app (`llm.tools_on`, `llm.py:138`). Every type inherits `builder_tools` (`j2_types.py:270-271`), so a live workflow writes files through `_run_tools` into the run output's folder. `_run_artifact` (the `artifacts/` path) is reached only when tools are off.

## 4. Approaches considered

| | Approach | Trade-off | Picked |
|---|---|---|---|
| A | **Two steps.** Step 1 reroutes document briefs onto the plan path and leaves the old chain unreachable for new runs. Step 2 deletes it. | Two branches, but a working, testable point between them. | **Yes. This document is step 1, which now includes the artifacts and the library, at the owner's request.** |
| B | One branch that reroutes and deletes together. | About 60 functions, about 25 files and about 130 tests change with no working midpoint. | No |
| C | A new path behind a switch, with the old chain kept as the default. | Easiest rollback, but the hardcoding stays live and two paths must be kept. | No |

## 5. Design

### 5.1 Planner: no document types, documents are named files

**Document forms leave the planner and the picker, by form, not by flag.** A type whose form has a section `template` is not offered. This covers shipped types (prd, hld, lld, business_report, agent_prd, agent_hld, agent_lld) and local ones such as the beta's `operating_design`.
- `j2_realization.type_list` leaves them out of TYPES.
- `api/settings.output_types` gives them `pin: false`, so the start page does not offer them.
- `j2_types.create_problems` refuses a new type whose form has a template, with the reason "a written document is a file a workflow writes inside the product".
- The types stay in the data, so old runs still resolve them.

**Deliverables reply (`DELIVERABLES_FMT`), first planning call.**
- `deliverables[{type, why, new{label, form, recommended_practice}}]`. These are products only: forms `page`, `agent` or `notes` (below). There are no sections and no file.
- **New:** `documents[{file, why}]`. Each document the brief asks for, as a file name inside the product folder (`prd.md`, `pilot_report.md`). It is empty when the brief asks for none.
- `sends` is unchanged.
- Code checks: each `file` is a plain relative `.md` path, with no duplicates.

**A new folder form, `notes`, for briefs that ask only for writing** ("write a PRD and an HLD for X", with nothing to build).

| Field | Value |
|---|---|
| `output` | `"folder"` |
| `folder` | `"{name}"` |
| `file` | `"{name}/*"` |
| template | none |
| builder tools | yes |
| `check_types` | `file-exists`, `inside-folder`, `facts-present`, `heading-present`, `section-not-empty` |
| `export` | `docx` for each `.md` file |
| `preview` | `markdown` |
| `rubric` | the document form's three items, D-1 to D-3, with "section" read as "file" |
| `conditions` | `notes.json` (new): the document form's text conditions, without the section-per-item rules |

- Text files go under `templates/notes/` (intake, charter, builder, atom_rules).
- `j2_types.load` requires a `test_runner` for every folder output today (`j2_types.py:23`, `400-407`). P56 makes `test_runner` required only for a form that declares `"tests": true`. The `agent` form gets `"tests": true`, so it is unchanged.
- **With tools off**, folder forms are not offered (`j2_realization.py:279-281`). A documents-only brief then stops with the plain message "Writing documents needs builder tools; none are available for this run." It does not fall back to the old document chain.

**Prompt and data edits (P56):**

| Where | Today | After |
|---|---|---|
| `agents/j2/adaptation.md:87` | "e.g. the HLD before the LLD"; a new type gives "its sections in order and its file" | "a type after every type it reads"; a new type gives label, form and recommended_practice. Documents the brief asks for go in `documents` as files inside the product. |
| `agents/j2/adaptation.md:129` | "For a document output (PRD, HLD, LLD), the workflow that writes the section delivers it." | Removed. |
| `agents/j2/adaptation.md:25` | `sections:` in the proposal shape | Removed. |
| `agents/j2/stages.json` engineering | `output` "Architecture (HLD + LLD)"; `thinking` and `approach` say "high-level and low-level design" | "Architecture: components, interfaces, data model"; the same wording in `thinking` and `approach` |
| `agents/j2/stages.json` build `approach` | "one section per workflow" | "one output per workflow" |
| `j2_realization` judge T1 (`:365-369`) | "a new type whose sections fit" | "a new type whose form fits" |
| `j2_realization` D1 (`:348`) | "document heading" | "the output's heading" |
| `j2_realization.types_text` (`:638-651`) | new type "its sections in order and its file"; sends are of "a finished document" | new type by form; sends are of "a finished file" |
| `j2_realization.type_list` (`:285`) | `needs` is set only for the document form | `needs` and `after` both come from `depends_on` |
| `j2_realization.deliverable_mocks` | chains every type's workflow to the one before | one workflow per deliverable, plus one per named document, no forced chain |

### 5.2 Which product the run builds

The rewritten `_plan_stages` (`j2.py:5879`) has no document branch.
- **Run output.** It is the first deliverable whose form is `page` or `agent`. If there is none, it is the first `notes` deliverable.
- **A second product** is dropped with a visible system line ("Only one product is built per run: <name> is left out"). Today this happens silently (`j2.py:5905-5908`).
- **Documents.** `self.run_documents = documents` (from §5.1). They are files inside the run output's folder. For a `page` run output they are files beside `site/` (§5.4).
- **Stages.**
  - With sends: `self.stages = [run output] + sends`.
  - Without sends: empty.
  - `docset` stays empty for new runs.
- **Messages.**
  - "Documents asked for: … each from the one before" is not posted.
  - The line "A send needs a document to send. Ask for a PRD, HLD or LLD as well" becomes "A send needs a written file to send; nothing will be sent." It is posted only when there are sends and no named document.
- **Run templates** (`J2_RUN_TEMPLATES` and `J2_AUTO_REUSE`, both off by default). `_auto_reuse_pick` (`j2.py:4269-4282`) and `_run_tpl_start` use the same rule. An old run template's document-form stages are dropped with a note, and its other rows are kept.
- **`J2_OUTPUT`.** A saved start-page choice naming a document-form type (`J2_OUTPUT=prd`) is ignored. The planner chooses instead, and a system line says so once.

### 5.3 The judged plan runs, and every named document is written by a judged workflow

- **Two planning calls, as on 1 Dec.**
  - The first, before the charter (`_deliverables`), picks the product, the documents and the sends.
  - The second, after the charter (`_realization_plan`), is the lens plan that runs.
- **No `types=` on the second call.** It is not passed, so runs without documents keep their prompts and goldens.
- **Documents reach the second call through `extra`.** When `run_documents` is not empty, `_real_note` adds one block: "THE BRIEF ASKS FOR THESE DOCUMENTS, each a file inside the product folder, each written by exactly one workflow whose outputs name it: `prd.md` (why) …".
- **A new code rule in `plan_faults`.** Every named document is in exactly one workflow's `outputs`. A missing one is a plan fault, revised like any other.
- **Identity's charter.** Identity's intake task lists the named documents, so the charter gets one done-when item for each, naming the file and what it must state, for example "`prd.md` states the problem, the users and the success measures from the brief". These items are checked on the folder by the run output form's own checks (`file-exists`, `facts-present`, and for `notes` `heading-present`). Audit reads the folder as it did on 1 Dec.
- **Priority's prompt.** It says file workflows "cover no done-when item by design" (`j2.py:9625-9630`). That stays true for planning files the brief did not ask for. A workflow that writes a named document covers that document's item.
- **`_realization_applies`.** New runs never set `self.doc`, so the gate already admits them. The `not self.doc` clause stays only for follow-ups on old document-chain runs (Goal 6).

### 5.4 Where files go

| Run output | Tools | A workflow's file goes to |
|---|---|---|
| `agent` or `notes` (folder) | on | `<folder>/<file>`, through `_run_tools` (as on 1 Dec) |
| `page` | on | the tools builder's folder, published beside `site/` (the builder decides the paths; documents are named by `run_documents`) |
| `page` | off | `artifacts/<file>`, through `_run_artifact` (unchanged). For named documents, item checks and Audit read `artifacts/` as well as the page. |

**Builder's check.** For a page run with tools on, confirm where `_publish_out` places a non-page `.md` file, and that the item checks find it. If they don't, widen the item-check base to the run folder for named documents only.

### 5.5 Where the next phase plugs in

A workflow reaches its output through one of three builders:
- `_run_tools` (tools on);
- `_run_artifact` (tools off, a file);
- the page section builder.

Each builds a brief from the charter, the workflow's goal and done-test, and the upstream outputs. The next phase adds one input there: a template for this workflow's output, made on the fly. Step 1 only makes sure no workflow of a new run gets a template-section brief (`doc_plan_data`, `_doc_prompt`).

### 5.6 One artifact per workflow output

Today `artifacts.json` (`j2_artifacts.rows`) has one row per file, labelled only with the product type and `workflows: []`. The 1 Dec rows for `triage_rules.md` do not name W-4.

**After:** when a workflow's atom checks pass, each file in its `outputs` gets a row. New fields are in **bold**:

| Field | Value |
|---|---|
| **`workflow`** | the workflow's id, for example `W-4` |
| **`workflow_name`** | its name |
| **`stage`** | its stage |
| **`zone`** | its certainty zone |
| `file` | as today |
| `sha256` | as today |
| `version` | as today |
| `time` | as today |
| `type`, `form` | the run output's |
| **`document`** | true when the file is a named document |

- A file rewritten by a later workflow gets a new row with that workflow and a new version.
- `workflows: [...]` is filled for every row.
- The Artifacts tab shows the workflow and stage on each row.

### 5.7 The library stores every passed artifact, shared by every team

**Where.** `<data>/library/artifacts/`, beside the template library (`J2_LIBRARY_DIR`), shared by every team.

```
library/artifacts/<artifact-slug>/v<N>/<file name>
library/artifacts/<artifact-slug>/v<N>/meta.json
library/index.json   gains "artifacts": [{slug, name, versions: [{version, sha256, time, team, run, workflow, stage, zone}]}]
```

**`<artifact-slug>`** is the product type and the file path, for example `pulse_app--triage_rules-md`. `meta.json` holds:
- team id and run id;
- workflow id and name;
- stage and zone;
- the done-test;
- the check results;
- sha256, time, and the brief's first line.

**When.** As soon as the workflow's checks pass (§5.6), not at run end, so a run that stops later still keeps what passed.

**Versions.** Immutable, keyed by sha256, the same way templates are stored (`j2_template_lib._store`). The same sha means the same version and nothing is written. Any change makes `v<N+1>`.

**Lock.** The same `<library>/.lock` as the template library (P10), with the same 30-second wait. A busy library never fails a run: the artifact is skipped with an event and stored on the next pass.

**Secrets are never copied.** These are skipped, with an event naming them:
- files named `.env*`, `*.pem`, `*.key`, `*.p12`, `credentials*` or `*token*`;
- files whose text matches the connector layer's existing secret patterns (`sutra_app/connectors/egress.py`; the builder picks the exact function).

**Size.** A file over 1 MB is recorded in `meta.json` without its content.

**Code.** A Sutra-owned module, `sutra_app/engine/artifact_store.py`, not vendored. It is called from a P56 hook at the pass point. It is off for offline mock runs unless a test sets `J2_LIBRARY_DIR`.

**View.** The team's Library page (`/d/{dept}/library`, `api/library.py`) gains an Artifacts list: name, latest version, team, run, workflow, stage and zone, with the file viewable. Every team sees every team's artifacts (owner's choice).

**Reuse.** None in this step.

### 5.8 Sends

A send stays a short stage after the run output (`_deed_stage`). Its source changes:
- **Today:** "the last finished document" (`next(reversed(self.docs))`).
- **After:** the newest named document file. If there is none, the newest `.md` artifact of the run. If there is none of either, the send is skipped with a message.
- `j2_send.check` already accepts any existing file (`j2_send.py:252-255`). Only its evidence wording changes from "document" to "file".

### 5.9 Old runs

- The document-chain code is untouched in this step. Rehydrate (`rehydrate.py`), the views (`views.docs`, `documents.json`, `stage-*.json`), the Documents tab and the `.docx` export keep working for old run folders.
- A follow-up on an old document chain continues on its old path.
- New runs write no `documents.json` and no `stage-<doc>.json`. The Documents tab shows a new run's named documents from `artifacts.json` (`document: true`), each with its `.docx`. It never shows an empty "design documents" block.

## 6. Tests and proof

**New tests, offline with the mock planner:**
1. A brief asking for an app plus a PRD and an HLD:
   - the deliverables hold no document-form type, and `documents` = [`prd.md`, `hld.md`];
   - `self.doc` is false and `stages` holds no document;
   - `realization.json` workflows become J2 workflows one for one (names, order, W-ids);
   - `prd.md` and `hld.md` are written inside the product folder by the workflows that name them;
   - their charter items pass.
2. A documents-only brief builds a `notes` run output. No `stage-*.json` and no `documents.json` are written. With tools off, it stops with the §5.1 message.
3. A plan that leaves a named document unwritten gets a plan fault and is revised.
4. `type_list()` and `output_types()` offer no type whose form has a template, including a local one written to a temporary `J2_TYPES_DIR`. `create_problems` refuses form `document`.
5. No assembled planner or judge prompt contains "HLD", "LLD", "PRD", "high-level and low-level", "one section per workflow" or "sections fit".
6. A website run and an agent run that name no document produce prompts byte-identical to their goldens, apart from the recorded §5.1 wording edits.
7. `J2_OUTPUT=prd` is ignored, with one system line. An old run template with prd/hld/lld stages drops them, with a note.
8. A send after a run with `prd.md` sends `prd.md`, and its receipt check passes.
9. `artifacts.json` has one row per passed workflow output, with workflow, stage and zone. A rewritten file gets a new row and version.
10. The library store:
    - a passed output lands in `library/artifacts/.../v1`;
    - the same sha writes nothing;
    - a change writes `v2`;
    - `.env`, `*.key` and a file holding a token pattern are skipped, with an event;
    - a held lock skips without failing the run;
    - the index lists it.
11. Rehydrating an existing document-chain run folder (fixture in `test_engine_rehydrate_chain.py`) still works.

**Existing tests.**
- Tests that drive the old chain directly (`mock_deliverables=["prd", ...]`, `doc_run` helpers) keep passing, because the code is still there.
- Planner, type-list and prompt-golden tests are updated, and each change is named in the commit.
- Legacy `j2_flow_test.py`: `prd_run` (3568-3605) and the three blocks that make document-form types (9514, 10065, 10130) are updated to the new behaviour, and `EXPECTED.json` is re-pinned.

**Gate.** `scripts/gate.sh`, run in the foreground.

**Beta.** `scripts/py scripts/install_app.py beta`, then the owner reruns the 27 Nov Pulse brief and checks:
- `deliverables.json` names one product and the documents as files, with no prd/hld/lld/agent_*/operating_design type;
- the `realization.json` workflows are W-1 to W-n;
- the documents sit in the product folder;
- each passed output is in the Library page's Artifacts list.

## 7. Decided by the owner

- Remove the document-stage hardcoding. The realization and certainty plan decides the work (1 Dec run = target behaviour).
- Deliverables stay, named by the plan for each brief (choice A).
- Approach A, step 1 only (reroute). Deletion is a separate step.
- Documents are files inside the product folder.
- Every workflow output is also an artifact, stored in the library, in this phase.
- The library is shared by every team.
- Templates made on the fly for each workflow are the next phase.

## 8. My calls (the owner can overturn any of them)

| # | Call | Why |
|---|---|---|
| 1 | Filter document types by form, not by a flag | A flag misses local types such as the beta's `operating_design`, which would restart the chain. |
| 2 | Documents are a `documents[{file, why}]` list next to the product, not deliverable types | One product per run keeps every check and Audit on one folder. The named list keeps "named per brief, with a why" and lets code check that each one is written. |
| 3 | A `notes` folder form for writing-only briefs; with tools off they stop with a message | A folder form needs builder tools to write files, and falling back to the old chain would keep the hardcoding alive. |
| 4 | No `types=` on the second planning call; documents go in through `extra` only when named | Runs that ask for no document keep their prompts. |
| 5 | Library store only when a workflow's checks pass, and no reuse yet | Failed attempts aren't worth keeping; reuse belongs with the template phase. |
| 6 | Secrets are skipped by file name and by pattern; files over 1 MB are kept as metadata | The library is shared by every team. |
| 7 | The library store is a Sutra-owned module behind a short P56 hook | Less vendored code to patch. |
| 8 | Patch P56, decision D472 | Next free numbers after fetching 50f5e292. Re-check before committing. |

## 9. Left to the builder

- The text of `templates/notes/*` and `conditions/notes.json`, starting from the document form's files.
- How P56 splits into anchors, and where new helpers sit.
- The exact pass point for the §5.6 and §5.7 hook in each of the three builders.
- The page-run file placement check in §5.4.
- The Artifacts list layout on the Library page.
- The secret-pattern function to reuse from `connectors/`.
