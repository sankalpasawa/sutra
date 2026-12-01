# Plan Runs Documents: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A brief that asks for documents runs Adaptation's judged plan like any app run, with no PRD/HLD/LLD document chain. Each document is a file inside the product folder. Every workflow output whose checks pass becomes an artifact in the run and in the shared library.

**Architecture:**
- **Planning.** Document-form types leave the planner and the start page (filtered by form). The planner's first call names one product plus `documents[{file, why}]`. The charter's lens plan (the second call) must give each named document to exactly one workflow.
- **Building.** Files are written by the existing tools builder (or `_run_artifact` with tools off) inside the run output.
- **Recording.** A pass hook writes one `workflow_artifacts.jsonl` line per output and stores the file in `<data>/library/artifacts/` through a new Sutra-owned module, `artifact_store.py`.
- **Old code.** The document-chain code stays, unreachable for new runs. Step 2 deletes it.

**Tech stack:** Python 3.9+ (vendored J2 engine), pytest, FastAPI routes, vanilla JS UI.

**Spec:** `sutra-pro/docs/superpowers/specs/2026-12-01-plan-runs-documents-design.md`. The code map is in `2026-12-01-plan-runs-documents-map.md`. Paths below are relative to `sutra-pro/`. `E/` means `sutra_app/engine/`.

## Global Constraints

**Patch and decision numbers.** Patch **P56**, decision **D472**. Re-check after `git fetch origin` before the last commit: on 2026-12-01, main `50f5e292` and every branch leave both free.

**Vendored code (D13).**
- Vendored files are edited directly, and each hunk is mirrored as `Edit("P56", file, old, new)` in `scripts/vendor_j2.py` (Task 12).
- New code that does not need to be in J2's files goes in Sutra-owned modules (`E/artifact_store.py`).

**Baseline red, never "fixed" by this work.** These are expected failures:
- `test_engine_vendor` (3 tests);
- `test_engine_prompts` `[prd]`, `[design_docs]`, `test_recorder_writes_checks_and_refuses_without_a_source`;
- the FAST flow script stops at `docs_chain`.

Task 0 records the exact list, and no task may add to it.

**Prompts.**
- Runs that name no document keep byte-identical prompts, except for the §5.1 wording edits (stages.json engineering/build, judge T1/D1, adaptation.md lines 25/87/129, `types_text`).
- Goldens change only in Task 12, and every changed digest is named in the commit.

**Commits.**
- Author identity is `hybridbonfire`. Check `git config user.name` first, and never pass `-c user.name`.
- End each message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Names and paths.** No owner name, login or absolute home path in any file (`tests/test_ownership.py`).

**Tests.**
- Offline only. Never run `scripts/live_smoke.py`.
- `scripts/gate.sh` runs in the foreground (Task 13).

**Exact strings:**

| Use | Text |
|---|---|
| Tools-off stop | "Writing documents needs builder tools; none are available for this run." |
| Second product left out | "Only one product is built per run: {name} is left out." |
| Send with no document | "A send needs a written file to send; nothing will be sent." |
| `J2_OUTPUT` ignored | "The start page chose {label}, a document type; the plan decides what is built, so that choice is not used." |
| `create_problems` refusal | "form {form!r} is not offered: a written document is a file a workflow writes inside the product" |

**Library store:**
- path `<library>/artifacts/<slug>/v<N>/<file name>` plus `meta.json`;
- slug `f"{s(product)}--{s(rel)}"`, where `s(x) = re.sub(r"[^a-z0-9]+", "-", x.lower()).strip("-")`; for example `pulse_app` + `triage_rules.md` gives `pulse-app--triage-rules-md`;
- 1 MB content cap;
- same lock as the template library (`<library>/.lock`, 30 s).

**Secret file names skipped:** `.env*`, `*.pem`, `*.key`, `*.p12`, `credentials*`, `*token*`. Content is also skipped when `sutra_app.connectors.egress.scan(text)[1]` is non-empty.

## Review Focus

| # | Input or failure | Expected behaviour | Pinned by |
|---|---|---|---|
| 1 | A brief asks for documents, and the planner still names a document-form type (shipped or local, e.g. `operating_design`) | It is dropped as unknown, so the chain never starts | Task 4 `test_p56_plan_doc_type_named_anyway` |
| 2 | A named document path is `pulse_agent/prd.md`, `../x.md`, `/abs.md`, `prd.txt` or a duplicate | The product folder prefix is stripped; the rest are refused with an event; never written outside the product | Task 3 `test_p56_documents_parse` |
| 3 | Two workflows write the same file (1 Dec: W-1 and W-2 both wrote `research.md`) | Two artifact rows, versions by sha, no fault (the exactly-one rule applies to named documents only) | Task 8 `test_p56_rows_same_file_two_workflows` |
| 4 | Library folder unwritable, or the lock held | The run continues, and a `library_skipped` event names the file | Task 9 `test_p56_store_never_fails_the_run` |
| 5 | A follow-up on an old document-chain run | Continues on the old path (`self.doc` true) | Task 11 `test_p56_old_chain_follow_up` |

---

### Task 0: Baseline

**Files:** none changed.
**Interfaces:** Produces the baseline failure list that every later task compares against.

- [ ] **Step 1:** `cd sutra-pro && git status -sb`. Expect branch `plan-runs-documents`, with only `docs/superpowers/` untracked.
- [ ] **Step 2:** Run `scripts/py -m pytest tests/engine/test_run_blockers.py tests/engine/test_engine_patches.py tests/engine/test_engine_rehydrate_chain.py tests/engine/test_agent_docs.py tests/engine/test_engine_views.py tests/engine/test_engine_vendor.py tests/engine/test_engine_prompts.py tests/engine/test_engine_api_settings.py -q -p no:cacheprovider 2>&1 | tail -30`. Save the list of failed test ids to `docs/ai/plan-runs-documents/baseline.md`. Expect only the Global Constraints baseline reds.
- [ ] **Step 3:** Commit the baseline file: `docs: baseline for plan-runs-documents (D472)`.

### Task 1: Document forms leave the planner, the picker and new types

**Files:**
- Modify: `E/j2_types.py` (new helper; `create_problems` at about line 471)
- Modify: `E/j2_realization.py:276-286` (`type_list`)
- Modify: `E/api/settings.py:96-100` (`output_types`)
- Test: `tests/engine/test_plan_runs_documents.py` (new; imports fixtures from `test_engine_patches` as `test_run_blockers.py` does)

**Interfaces:**
- Produces: `j2_types.templated_form(form: str, path=None) -> bool`. True when `forms(path)[form]` has a `template`.
- Produces: `type_list()` never lists a type whose form is templated, shipped or local. `needs` and `after` both equal `depends_on` for every form.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_type_list_has_no_templated_form(j2):
    assert all(not j2.j2_types.templated_form(t["form"]) for t in j2.j2_realization.type_list())
    assert {"prd", "hld", "lld", "agent_prd", "business_report"}.isdisjoint(t["name"] for t in j2.j2_realization.type_list())

def test_p56_local_document_type_is_hidden(j2ft):      # a local type such as the beta's operating_design
    j2ft.j2_types.create("operating_design", "Operating design", ["Scope"], "operating_design.md", form="document")
    assert "operating_design" not in [t["name"] for t in j2ft.j2_realization.type_list()]
    assert "operating_design" in j2ft.j2_types.names()      # still resolvable for old runs

def test_p56_create_refuses_templated_form(j2):
    assert any("is not offered" in p for p in j2.j2_types.create_problems("my_doc", "My doc", ["A"], "my_doc.md", form="document"))

def test_p56_picker_pins_no_document(j2):
    from sutra_app.engine.api import settings
    assert not [e for e in settings.output_types() if e["pin"] and e["form"] == "document"]
```

The local-type test creates the type before the refusal exists. Use the `_create` internal if `create` already refuses at that point.

- [ ] **Step 2:** Run `scripts/py -m pytest tests/engine/test_plan_runs_documents.py -k "type_list or local_document or create_refuses or picker" -q`. Expect 4 FAIL.
- [ ] **Step 3: Implement.**
  - Add `templated_form`.
  - `type_list` filters on `not templated_form(t["form"])`.
  - `create_problems` returns the Global Constraints refusal string first, when `fs[form].get("template")`.
  - `output_types` sets `pin = (deliverable or host) and not templated_form(form)`.
- [ ] **Step 4:** Rerun Step 2 (expect PASS), then `tests/engine/test_engine_api_settings.py` and `tests/engine/test_agent_docs.py`. Any newly red test must assert the old pin or type list: update its assert to the new rule and name it in the commit.
- [ ] **Step 5:** Commit: `P56 (D472): a document form is not offered to the planner, the start page or a new type`.

### Task 2: The `notes` folder form

**Files:**
- Modify: `E/artifacts/types.json` (`forms`: add `notes`; add `"tests": true` to `agent`)
- Create: `E/templates/notes/{intake.md,charter.txt,builder.md,atom_rules.md}`, copied from `E/templates/document/*`, then changed as below
- Create: `E/conditions/notes.json`, from `E/conditions/document.json` without the section-per-item rules
- Modify: `E/j2_types.py:23,396-407` (`test_runner` is required only when `entry.get("tests")`)
- Test: `tests/engine/test_plan_runs_documents.py`

**Interfaces:**
- Produces: form `notes` with `output "folder"`, `folder "{name}"`, `file "{name}/*"`, `export "docx"`, `preview "markdown"`, `check_types ["file-exists","inside-folder","facts-present","heading-present","section-not-empty"]`, the rubric D-1..D-3 with "section" read as "file", and `conditions "notes.json"`.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_notes_form_loads(j2, tmp_path):
    j2.j2_types.create("campus_notes", "Campus notes", None, form="notes")
    d = j2.j2_types.load("campus_notes")
    assert d["output"] == "folder" and d["folder"] == "campus_notes" and d["export"] == "docx"
    assert "heading-present" in d["check_types"] and not d.get("test_runner")

def test_p56_agent_form_still_needs_test_runner(j2, monkeypatch):
    assert j2.j2_types.forms()["agent"]["tests"] is True
    forms = {**j2.j2_types.forms(), "agent": {**j2.j2_types.forms()["agent"], "test_runner": None}}
    monkeypatch.setattr(j2.j2_types, "forms", lambda path=None: forms)
    j2.j2_types.create("no_runner", "No runner", None, form="agent")
    with pytest.raises(ValueError, match="test_runner"):
        j2.j2_types.load("no_runner")
```

If `load` reads forms through another accessor (`_read_types`), patch that one instead. The assert is the same.

- [ ] **Step 2:** Run the tests. Expect FAIL: unknown form `notes`.
- [ ] **Step 3: Implement.** The template texts:
  - `intake.md`: "one done-when item per file the brief asks for, naming the file and what it must state". Remove `{sections}`.
  - `charter.txt`: the document charter's keys, with `done_when` described as "one per file".
  - `builder.md` and `atom_rules.md`: "you write the file(s) your workflow names inside the folder; headings and facts are checked by code".
- [ ] **Step 4:** Run the tests (expect PASS), then the `test_engine_patches.py -k "folder or ft"` subset (expect no new reds).
- [ ] **Step 5:** Commit: `P56 (D472): a notes folder form for briefs that ask only for writing`.

### Task 3: The planner names documents as files, and its prompts stop steering

**Files:**
- Modify: `E/j2_realization.py`:
  - `DELIVERABLES_FMT` (558-562): `new{label,form,recommended_practice}`, plus `"documents": [{"file": str, "why": str}]`;
  - `types_text` (638-651);
  - judge T1 (365-369) and D1 (348) wording;
  - `deliverable_mocks` (1193-1214);
  - new `documents(p)`.
- Modify: `E/agents/j2/adaptation.md` lines 25, 87, 129.
- Modify: `E/agents/j2/stages.json` engineering (`output`, `thinking`, `approach`) and build (`approach`).
- Test: `tests/engine/test_plan_runs_documents.py`

**Interfaces:**
- Produces: `j2_realization.documents(plan: dict, product: str | None = None) -> tuple[list[dict], list[str]]`. Returns `([{file, why}], problems)`.
  - Strips a leading `"{product}/"`.
  - Refuses absolute paths, `..`, a suffix other than `.md`, and duplicates.
- Produces: `deliverable_mocks(goal, offline, sends=..., documents=None)`.
  - One workflow per deliverable (`serves` = it, `inputs_from` []).
  - Plus one workflow per document (`outputs [file]`, `serves` = the first deliverable).
  - No chain.

- [ ] **Step 1: Write the failing tests**

```python
@pytest.mark.parametrize("raw,want,bad", [
    ([{"file": "prd.md", "why": "w"}], ["prd.md"], 0),
    ([{"file": "pulse_agent/prd.md", "why": "w"}], ["prd.md"], 0),
    ([{"file": "../x.md", "why": "w"}, {"file": "/a.md", "why": "w"}, {"file": "prd.txt", "why": "w"}], [], 3),
    ([{"file": "prd.md", "why": "a"}, {"file": "prd.md", "why": "b"}], ["prd.md"], 1),
    (None, [], 0), ("prd.md", [], 1)])
def test_p56_documents_parse(j2, raw, want, bad):
    docs, problems = j2.j2_realization.documents({"documents": raw}, product="pulse_agent")
    assert [d["file"] for d in docs] == want and len(problems) == bad

def test_p56_prompts_do_not_steer(j2):
    R = j2.j2_realization
    text = R.planner_system() + R.types_text(R.type_list()) + json.dumps(R.STAGES) + json.dumps(R.DELIVERABLE_QUESTIONS) + json.dumps(R.QUESTIONS)
    for word in ("HLD", "LLD", "PRD", "high-level and low-level", "one section per workflow", "sections fit"):
        assert word not in text, word

def test_p56_mock_plan_has_no_chain(j2):
    m = j2.j2_realization.deliverable_mocks({"statement": "x", "brief": True}, lambda i: ["website"], documents=[{"file": "prd.md", "why": "w"}])
    wfs = json.loads(m["plan"])["workflows"]
    assert all(not w["inputs_from"] for w in wfs) and ["prd.md"] in [w.get("outputs") for w in wfs]
```

Use the module's real names for `planner_system`, `STAGES` and the question tables (see `j2_realization.py:339-369, 600-605`).

- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3:** Make the edits in the spec §5.1 table, word for word.
- [ ] **Step 4:** Run the tests (expect PASS), then `tests/engine/test_run_blockers.py -k p54_send` and `test_engine_patches.py -k p46`. Stand-ins for `deliverable_mocks` take the new keyword; change no assert.
- [ ] **Step 5:** Commit: `P56 (D472): the planner names documents as files; no prompt steers to PRD, HLD or LLD`.

### Task 4: `_deliverables` and `_plan_stages`: one product, its documents, no chain

**Files:**
- Modify: `E/j2.py` `_plan_stages` (5879-5920), `_deliverables` (5922-5983), `_auto_reuse_pick` (4269-4282), `_run_tpl_start` (4300-4333), and `reset` (4100-4121: add `run_documents = []`)
- Test: `tests/engine/test_plan_runs_documents.py`

**Interfaces:**
- Consumes: `j2_realization.documents` and `templated_form` (Tasks 1 and 3).
- Produces: `J2Run.run_documents: list[{file, why}]`, set by `_deliverables` from `documents(r["plan"], product)`.
- Produces: `_plan_stages()`:
  - picks the run output: the first chosen of form page/agent, else the first notes;
  - sets `stages = [output] + plan_sends` when there are sends, else `[]`;
  - leaves `docset == []`.

- [ ] **Step 1: Write the failing tests.** Use `planned(...)` from `test_run_blockers.py` (import it) with `mock_deliverables` as below.

```python
def test_p56_plan_app_plus_documents(j2ft, make_run_ft, monkeypatch):
    run = planned_docs(j2ft, make_run_ft, monkeypatch, [FT], documents=["prd.md", "hld.md"])
    run._plan_stages()
    assert run.output == FT and run.stages == [] and run.docset == [] and not run.doc
    assert [d["file"] for d in run.run_documents] == ["prd.md", "hld.md"]
    assert not any("each from the one before" in t for t in texts(run))

def test_p56_plan_doc_type_named_anyway(j2, make_run, monkeypatch):
    run = planned_docs(j2, make_run, monkeypatch, ["prd", "website"])
    run._plan_stages()
    assert run.output == "website" and "prd" not in run.stages and not run.doc

def test_p56_plan_second_product_noted(j2ft, make_run_ft, monkeypatch):
    run = planned_docs(j2ft, make_run_ft, monkeypatch, ["website", FT])
    run._plan_stages()
    assert run.output == "website" and f"Only one product is built per run: {FT} is left out." in texts(run)

def test_p56_plan_documents_only_notes(j2ft, make_run_ft, monkeypatch):      # a notes deliverable created by the mock plan
    run = planned_docs(j2ft, make_run_ft, monkeypatch, ["campus_notes"], new={"campus_notes": "notes"}, documents=["prd.md"])
    run._plan_stages()
    assert run.output == "campus_notes" and run.folder

def test_p56_plan_documents_only_tools_off(j2, make_run, monkeypatch):
    run = planned_docs(j2, make_run, monkeypatch, [], documents=["prd.md"])
    assert run._plan_stages() is False
    assert "Writing documents needs builder tools; none are available for this run." in texts(run)

def test_p56_plan_send_needs_a_file(j2, make_run, monkeypatch):
    run = planned_docs(j2, make_run, monkeypatch, ["website"], sends=["send_email"])
    run._plan_stages()
    assert "A send needs a written file to send; nothing will be sent." in texts(run) and run.stages == []

def test_p56_j2_output_doc_type_ignored(j2, make_run, monkeypatch):
    monkeypatch.setenv("J2_OUTPUT", "prd")
    run = planned_docs(j2, make_run, monkeypatch, ["website"])
    run._plan_stages()
    assert run.output == "website" and sum("a document type; the plan decides" in t for t in texts(run)) == 1
```

`planned_docs` is a local helper over `planned` that also patches the mock plan's `documents`, `new` and `sends`. `make_run_ft` is `make_run` built on the `j2ft` module.

- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement** per spec §5.2.
  - Delete the `docs + deeds + site` split and the "Documents asked for" post, replacing them with the run-output rule.
  - The tools-off stop returns `False`, with `self.outcome = "Stopped: writing documents needs builder tools."`.
  - `_auto_reuse_pick` and `_run_tpl_start` drop templated-form stages, posting "Left out of the run template: {names} (document stages are planned as files now)."
  - Old `self.doc` paths stay untouched.
- [ ] **Step 4:** Run the tests (expect PASS). Then run `tests/engine/test_run_blockers.py` and `tests/engine/test_engine_patches.py`.
  - Tests that build a chain through `_plan_stages` with `mock_deliverables=["prd", ...]` now fail by design. Each is changed to call the old chain directly (set `run.stages`/`run.docset` and call `_begin_stage`, as `app_chain` does) or is updated to the new rule.
  - List each test in `docs/ai/plan-runs-documents/tests-changed.md`.
- [ ] **Step 5:** Commit: `P56 (D472): the plan's product is the run output; documents are its files, never stages`.

### Task 5: The charter plan writes each named document exactly once

**Files:**
- Modify: `E/j2_realization.py`: `plan_goal` gains `documents=None` and passes it to `plan_faults`; `plan_faults` (150-270) gains a rule.
- Modify: `E/j2.py`: `_realization_plan` (8801) passes `documents=self.run_documents`; `_real_note` (8777-8791) gets a block; Identity's intake task in `_identity_intake` (6927+); Priority's file-workflow note (9625-9630).
- Test: `tests/engine/test_plan_runs_documents.py`

**Interfaces:**
- Produces: `plan_faults(..., documents=None)`, with faults reading `"document {file} is written by no workflow"` and `"document {file} is written by {n} workflows"`. A workflow writes a document when `outputs` holds `file` or `<anything>/file`.
- Produces: `J2Run._docs_note() -> str`. Empty when `run_documents` is empty; otherwise the block from spec §5.3 ("THE BRIEF ASKS FOR THESE DOCUMENTS, ...") with one line per file and its why.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_fault_unwritten_document(j2):
    plan = {"workflows": [{"name": "a", "outputs": ["x/prd.md"]}, {"name": "b", "outputs": ["design.md"]}]}
    f = j2.j2_realization.document_faults(plan, [{"file": "prd.md"}, {"file": "hld.md"}])
    assert f == ["document hld.md is written by no workflow"]

def test_p56_note_only_when_documents(j2ft, make_run_ft):
    run = make_run_ft(); run._apply_output(FT); run.goal = {"statement": "x", "done_when": ["a"]}
    assert "THE BRIEF ASKS FOR THESE DOCUMENTS" not in run._real_note()
    run.run_documents = [{"file": "prd.md", "why": "the brief asks for it"}]
    assert "prd.md (the brief asks for it)" in run._real_note()

def test_p56_identity_lists_documents(j2ft, make_run_ft):
    run = make_run_ft(); run.run_documents = [{"file": "prd.md", "why": "w"}]
    assert "prd.md" in run._intake_task_text()      # name of the helper that builds Identity's intake text
```

`document_faults(plan, documents) -> list[str]` is the helper `plan_faults` calls. Use the real name of the function that assembles Identity's intake text.

- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.**
  - `document_faults` and its call from `plan_faults`.
  - `_docs_note`, appended in `_real_note`.
  - Identity's intake text gets "The brief asks for these documents, files inside the {noun}: {files}. Record one done-when item for each, naming the file and what it must state."
  - Priority's note: "…cover no done-when item by design, except a workflow that writes a document the brief asks for, which covers that document's item."
- [ ] **Step 4:** Run the tests (expect PASS), then `test_engine_patches.py -k "realization or p30"` (expect no new reds).
- [ ] **Step 5:** Commit: `P56 (D472): the charter plan must write every named document once; Identity records an item for each`.

### Task 6: End-to-end: an agent run writes its named documents and passes their items

**Files:**
- Modify (only if Step 2 shows a gap): `E/j2.py` item-check base for named documents (`_run_item_check`/`run_check`, about 12351-12367 and 1695); `_publish_out` (12018)
- Test: `tests/engine/test_plan_runs_documents.py`

**Interfaces:**
- Consumes: Tasks 4 and 5.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_agent_run_writes_prd_inside_folder(j2ft, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = whole_mock_run(j2ft, tmp_path, brief=SORT_BRIEF + " Also write a short PRD.", deliverables=[FT], documents=["prd.md"])
    assert (Path(run._out_dir()) / "prd.md").exists()
    item = next(i for i in run.goal["done_when"] if "prd.md" in i)
    assert run._item_status(item) == "built"
    assert not (Path(run.dir) / "documents.json").exists() and not list(Path(run.dir).glob("stage-*.json"))
    assert [w["name"] for w in run._all_wfs()][: len(run.real["plan"]["workflows"])] == [w["name"] for w in run.real["plan"]["workflows"]]

def test_p56_page_run_named_document_checked(j2, tmp_path, monkeypatch):
    run = whole_mock_run(j2, tmp_path, brief=BREW_LAB + " Also write a short PRD.", deliverables=["website"], documents=["prd.md"])
    item = next(i for i in run.goal["done_when"] if "prd.md" in i)
    assert run._item_status(item) == "built"
```

`whole_mock_run` is a local helper: `say(run, brief)` with `mock_deliverables` and the documents patched, then `drive(run)` from `test_engine_patches`. `_item_status` is the real accessor for an item's status (`ITEM_STATUSES`).

- [ ] **Step 2:** Run the tests. Record which assert fails. This is the spec §5.4 builder's check.
- [ ] **Step 3: Implement the smallest fix the failure shows.**
  - If the page run's item check cannot see `prd.md`, widen the check base to the run folder for items that name a file in `run_documents` only.
  - If the mock builder never writes the file, extend `mock_form_folder_files` / `_mock_artifact` to write a stub for each named document.
- [ ] **Step 4:** Run the tests. Expect PASS.
- [ ] **Step 5:** Commit: `P56 (D472): named documents are written in the product and their items pass`.

### Task 7: Sends read the newest named document

**Files:**
- Modify: `E/j2.py` `_deed_stage` (6416-6465) source selection
- Modify: `E/j2_send.py:238-269` (evidence wording "document" to "file")
- Test: `tests/engine/test_plan_runs_documents.py`

**Interfaces:**
- Produces: `J2Run._send_source() -> str | None`. A run-relative path, taken from:
  1. the newest named document (by mtime) under the run output;
  2. otherwise the newest `.md` artifact row;
  3. otherwise `self.docs` (old runs);
  4. otherwise None.

- [ ] **Step 1: Write the failing test**

```python
def test_p56_send_uses_named_document(j2ft, tmp_path, monkeypatch):
    run = whole_mock_run(j2ft, tmp_path, brief=SORT_BRIEF + " Write a PRD and email it.", deliverables=[FT], documents=["prd.md"], sends=["send_email"])
    rec = [r for r in receipts(run) if r.get("deed") == "send_email"][-1]
    assert rec["source"].endswith("prd.md") and rec["result"] in ("dry-run", "mock")
```

Match the receipt's real field names (`j2_send.check`).

- [ ] **Step 2:** Run it. Expect FAIL.
- [ ] **Step 3:** Implement `_send_source` and use it in `_deed_stage` in place of `next(reversed(self.docs))`. Keep the old branch for old runs.
- [ ] **Step 4:** Run it (expect PASS), then `test_run_blockers.py -k p54_send` (expect PASS).
- [ ] **Step 5:** Commit: `P56 (D472): a send reads the newest named document`.

### Task 8: One artifact row per passed workflow output

**Files:**
- Modify: `E/j2.py`: new `_output_passed(w)`, called at the pass point of `_run_tools` (about 12070+), `_run_artifact` (about 11912, before `self._handoff("coordination", kind="schedule")` when nothing failed) and the page section builder
- Modify: `E/j2_artifacts.py` `rows` (128-174): join `workflow_artifacts.jsonl`
- Modify: `sutra_app/library/records.py` (route for `workflow_artifacts.jsonl`), `E/host/loop.py:69-71` `SEED_FILES`, `sutra_app/ops/exporter.py` `TEAM_FILES`
- Test: `tests/engine/test_plan_runs_documents.py`, `tests/library/test_lib_records.py`

**Interfaces:**
- Produces: `J2Run._output_passed(w: dict) -> list[dict]`. For each file in `w["outputs"]` that exists under the run output or the run folder, it appends a JSON line to `<run>/workflow_artifacts.jsonl`:
  `{workflow, workflow_name, stage, zone, file, sha256, size, time, product, document: bool}`.
  It returns the lines and calls `artifact_store.store` (Task 9; until then a no-op hook `self._store_artifact(line, path)`).
- Produces: each `j2_artifacts.rows(d)` row carries `workflow`, `workflow_name`, `stage`, `zone`, `document` and `workflows: [workflow]` when a line matches its `file` (the newest line wins). Every extra line for the same file and a different sha adds a row with `version` = its order.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_rows_carry_workflow(j2ft, tmp_path, monkeypatch):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = whole_mock_run(j2ft, tmp_path, brief=SORT_BRIEF, deliverables=[FT])
    rows = j2ft.j2_artifacts.rows(run.dir)
    assert rows and all(r["workflow"] and r["stage"] and r["workflows"] == [r["workflow"]] for r in rows if r.get("workflow"))

def test_p56_rows_same_file_two_workflows(j2, tmp_path):
    d = tmp_path / "run"; d.mkdir()
    lines = [{"workflow": "W-1", "workflow_name": "a", "stage": "technical_research", "zone": "analyze", "file": "app/research.md", "sha256": "1" * 64, "size": 3, "time": "t1", "product": "app", "document": False},
             {"workflow": "W-2", "workflow_name": "b", "stage": "technical_research", "zone": "analyze", "file": "app/research.md", "sha256": "2" * 64, "size": 4, "time": "t2", "product": "app", "document": False}]
    (d / "workflow_artifacts.jsonl").write_text("".join(json.dumps(x) + "\n" for x in lines))
    rs = [r for r in j2.j2_artifacts.rows(str(d)) if r.get("file") == "app/research.md"]
    assert [r["workflow"] for r in rs] == ["W-1", "W-2"] and [r["version"] for r in rs] == [1, 2]
```

Plus a `check_record` test showing that `workflow_artifacts.jsonl` is accepted, in `test_lib_records.py`.

- [ ] **Step 2:** Run them. Expect FAIL.
- [ ] **Step 3:** Implement `_output_passed`, the three call sites, the `rows` join, and the records route.
- [ ] **Step 4:** Run them (expect PASS), then `tests/engine/test_engine_views.py` and `tests/library/test_lib_records.py` (expect no new reds).
- [ ] **Step 5:** Commit: `P56 (D472): every passed workflow output is its own artifact row`.

### Task 9: `artifact_store`: the shared library of artifacts

**Files:**
- Create: `E/artifact_store.py` (Sutra-owned, not vendored)
- Modify: `E/j2.py` `_store_artifact` hook, which calls `artifact_store.store`
- Test: `tests/engine/test_artifact_store.py`

**Interfaces:**
- Produces (all in `E/artifact_store.py`):
  - `slug(product: str, rel: str) -> str`
  - `is_secret(name: str, text: str | None) -> bool`
  - `store(lib: str, src: str, rel: str, meta: dict) -> dict`, returning `{"slug", "version", "created": bool}` or `{"skipped": reason}`. It never raises; `reason` is one of `"secret"`, `"busy"`, `"error: <type>"`.
  - `listing(lib: str) -> list[dict]`, from `index.json["artifacts"]`.
  - `item(lib: str, slug: str, version: int) -> dict`, which returns `meta` plus `text` (None when over 1 MB or binary).
- The index write goes through `j2_template_lib._library_lock()` and the same atomic `_write`.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_store_versions(tmp_path):
    from sutra_app.engine import artifact_store as S
    f = tmp_path / "triage_rules.md"; f.write_text("# Rules\n")
    a = S.store(str(tmp_path / "lib"), str(f), "pulse_app/triage_rules.md", {"workflow": "W-4"})
    b = S.store(str(tmp_path / "lib"), str(f), "pulse_app/triage_rules.md", {"workflow": "W-4"})
    f.write_text("# Rules\nmore\n")
    c = S.store(str(tmp_path / "lib"), str(f), "pulse_app/triage_rules.md", {"workflow": "W-16"})
    assert (a["version"], a["created"], b["created"], c["version"]) == (1, True, False, 2)
    assert a["slug"] == "pulse-app--triage-rules-md" == S.slug("pulse_app", "triage_rules.md")
    assert [v["version"] for v in S.listing(str(tmp_path / "lib"))[0]["versions"]] == [1, 2]

@pytest.mark.parametrize("name,text", [(".env", "A=1"), ("svc.key", "x"), ("slack_token.txt", "x"), ("notes.md", "api_key = sk-abc123def456")])
def test_p56_store_skips_secrets(tmp_path, name, text):
    from sutra_app.engine import artifact_store as S
    f = tmp_path / name; f.write_text(text)
    assert S.store(str(tmp_path / "lib"), str(f), "app/" + name, {})["skipped"] == "secret"
    assert not (tmp_path / "lib" / "artifacts").exists() or not any((tmp_path / "lib" / "artifacts").rglob(name))

def test_p56_store_never_fails_the_run(tmp_path, monkeypatch):
    from sutra_app.engine import artifact_store as S, j2_template_lib as L
    f = tmp_path / "a.md"; f.write_text("x")
    monkeypatch.setattr(L, "_library_lock", lambda: (_ for _ in ()).throw(L.LibraryBusy("busy")))
    assert S.store(str(tmp_path / "lib"), str(f), "app/a.md", {})["skipped"] == "busy"

def test_p56_store_big_file_meta_only(tmp_path):
    from sutra_app.engine import artifact_store as S
    f = tmp_path / "big.json"; f.write_bytes(b"0" * (1024 * 1024 + 1))
    r = S.store(str(tmp_path / "lib"), str(f), "app/big.json", {})
    assert S.item(str(tmp_path / "lib"), r["slug"], 1)["text"] is None
```

Plus, in `test_plan_runs_documents.py`: a whole mock agent run with `J2_LIBRARY_DIR=tmp/lib` lists one library artifact per passed output, `meta.json` holds `team`, `run`, `workflow`, `stage`, `zone` and `done_test`, and a `library_skipped` event appears for an `.env` output.

- [ ] **Step 2:** Run them. Expect FAIL (no module).
- [ ] **Step 3: Implement** per the Global Constraints values.
  - Team id comes from `J2_DEPT` or the run folder's `departments/<dept>/` segment.
  - With `J2_LIBRARY_DIR` unset, `_store_artifact` does nothing, so offline runs are unaffected.
- [ ] **Step 4:** Run them. Expect PASS.
- [ ] **Step 5:** Commit: `D472: artifact_store keeps every passed workflow output in the shared library`.

### Task 10: The library page lists artifacts

**Files:**
- Modify: `E/api/library.py` (routes `/api/library-artifacts` and `/api/library-artifacts/{slug}/{version}`); the view functions beside `library`/`library_item` in `E/views.py`, reading `ctx.library`
- Modify: the team library page script (the one that renders `/api/catalog`; find it with `grep -rn "api/catalog" sutra_app/ui`)
- Test: `tests/engine/test_engine_api_library.py` (or the existing file for library routes), plus a JS test beside the page's existing one

**Interfaces:**
- Consumes: `artifact_store.listing` and `item` (Task 9).
- Produces:
  - `GET /api/library-artifacts` returns `{"schema": "library-artifacts/1", "artifacts": [{slug, name, latest, team, run, workflow, stage, zone, versions}]}`.
  - `GET /api/library-artifacts/{slug}/{version}` returns `item(...)`, or 404.

- [ ] **Step 1:** Write failing route tests. Seed a library with two artifacts from two teams. The list holds both for either `?dept=` (every team sees every team's, per the owner's choice). An unknown slug gives 404. A path-traversal slug (`..%2F`) gives 404.
- [ ] **Step 2:** Run them. Expect FAIL.
- [ ] **Step 3:** Implement the routes and an "Artifacts" section on the library page: name, latest version, team, workflow, stage and zone; a click shows the text.
- [ ] **Step 4:** Run the route tests and the page's JS test. Expect PASS.
- [ ] **Step 5:** Commit: `D472: the library page lists every team's stored artifacts`.

### Task 11: Documents tab and old runs

**Files:**
- Modify: `E/views.py:399-424` (`docs()`): for a run without `documents.json`, list the `artifacts.json`/`workflow_artifacts.jsonl` rows with `document: true`, each with `.docx` when one exists (`host/export.py:80-98` extends the `.docx` copy to these files)
- Test: `tests/engine/test_plan_runs_documents.py`, `tests/engine/test_engine_views.py`

**Interfaces:**
- Consumes: Task 8 rows.

- [ ] **Step 1: Write the failing tests**

```python
def test_p56_docs_tab_new_run(j2ft, tmp_path, monkeypatch):
    run = whole_mock_run(j2ft, tmp_path, brief=SORT_BRIEF + " Also write a short PRD.", deliverables=[FT], documents=["prd.md"])
    v = views.docs(run.dir)
    assert [x["file"].rsplit("/", 1)[-1] for x in v["documents"]] == ["prd.md"] and "design documents" not in json.dumps(v)

def test_p56_old_chain_follow_up(j2ft, tmp_path, monkeypatch):
    run = app_chain(j2ft, tmp_path, monkeypatch, script=OK_SCRIPT)      # from test_run_blockers
    nxt = follow_up(j2ft, tmp_path, run)
    assert nxt.docset and nxt.stages      # the old path is restored as before
```

Use the real shape of `views.docs`.

- [ ] **Step 2:** Run them. Expect the first to FAIL and the second to PASS (the guard).
- [ ] **Step 3:** Implement the `docs()` branch and the `.docx` copy for named documents.
- [ ] **Step 4:** Run them, then `test_engine_views.py`, `test_engine_rehydrate_chain.py` and `test_engine_rehydrate.py`. Expect PASS, with no new reds.
- [ ] **Step 5:** Commit: `D472: a new run's named documents show in the Documents tab`.

### Task 12: Goldens, legacy flow script, vendoring record, decision

**Files:**
- Modify: `tests/engine/golden/prompts_*.json`, re-recorded with `scripts/record_engine_golden.py` (only the goldens whose prompts hold the §5.1 wording)
- Modify: `tests/engine/legacy/j2_flow_test.py` blocks `prd_run` (3568-3605) and the three new-type blocks (9514, 10065, 10130), now asserting the new behaviour; then `tests/engine/legacy/EXPECTED.json` (new sha)
- Modify: `scripts/vendor_j2.py`: `Edit("P56", ...)` for every hunk in `j2.py`, `j2_realization.py`, `j2_types.py`, `j2_artifacts.py`, `j2_send.py`, `agents/j2/adaptation.md`, `agents/j2/stages.json`, `artifacts/types.json`; the new `templates/notes/*` and `conditions/notes.json` as data; the PATCH_NOTES row for P56; the comment `"P1" .. "P56"`
- Modify: `E/VENDORED.md`, taken from a derivation the way D470 did it (`git archive ee659fb54aec75bf7f5139516791aee20a0474fa prototypes/j2 | tar -x --strip-components=2 -C <empty dir>`, then `scripts/py scripts/vendor_j2.py --source <dir> --commit ee659fb5... --dest <scratch copy>`, then copy only `VENDORED.md`)
- Modify: `tests/engine/test_engine_vendor.py` (patch table to P56, one mark)
- Modify: `docs/DECISIONS.md` (`## D472 — The judged plan runs every brief; documents are files of the product; every passed output is an artifact in the shared library (P56; amends D165, D458, D470)`, with Sources, Decided, Why, Rejected and Diagram) and `docs/diagram/decisions.json`
- Test: `tests/test_diagram_decisions.py`, `tests/engine/test_engine_prompts.py`, `tests/engine/test_engine_legacy.py` (run with `SUTRA_SLOW=1`)

- [ ] **Step 1:** Re-record the goldens. For each changed file, `git diff --stat` and the changed digests go into `docs/ai/plan-runs-documents/goldens.md`. The calls, outcome and spend are unchanged.
- [ ] **Step 2:** Update the legacy blocks. `SUTRA_SLOW=1 scripts/py -m pytest tests/engine/test_engine_legacy.py -q`: the blocks pass, with no new failures against the baseline list. Re-pin `EXPECTED.json`.
- [ ] **Step 3:** Write the vendoring record and run the derivation. j2.py's residual hunks against the derivation are the baseline's 203 lines, and `--check` problems equal the baseline's 25.
- [ ] **Step 4:** Write D472 and the decisions.json entry. Run `scripts/py -m pytest tests/test_diagram_decisions.py tests/engine/test_engine_vendor.py tests/engine/test_engine_prompts.py -q`. Expect only the baseline reds.
- [ ] **Step 5:** Commit: `D472 (P56): goldens, legacy flow, vendoring record and the decision`.

### Task 13: Gate, beta, push

- [ ] **Step 1:** Run `git fetch origin`. If `origin/main` moved, `git merge origin/main`, re-check P56/D472, and renumber if they were taken.
- [ ] **Step 2:** Run `scripts/gate.sh` in the foreground. Pass means the failures equal the baseline list from Task 0 (the full-gate baseline is taken in a scratch clone of `50f5e292` if Task 0 did not run it). Paste the summary line into `docs/ai/plan-runs-documents/implementation.md`.
- [ ] **Step 3:** Run `scripts/py scripts/install_app.py beta`. On this Windows PC it installs to `%LOCALAPPDATA%\Programs\Sutra Pro Beta`. If it exits 3 (the app is busy), wait and ask; never use `--force`. Tell the owner:
  - the version and commit;
  - that the data is in `~/.sutra-pro-beta`;
  - what to try: rerun the 27 Nov Pulse brief, then check `deliverables.json` (one product, documents as files), W-1 to W-n equal `realization.json`, documents inside the product folder, and the Library page's Artifacts list.
- [ ] **Step 4:** `git push origin plan-runs-documents`. Wait for `sutra-pro-ci` to go green, then `git push origin plan-runs-documents:main` (AGENTS.md step 4). Do not release.
