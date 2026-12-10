# Adaptation writes a template for every workflow

Design for to-do T3 of the plan "structure for how a workflow is designed" (T1 and T2: `2026-12-07-workflow-how-design.md`). Agreed with the owner on 10 Dec 2026:

- Route 2: Adaptation writes each template from scratch, with no hand-written base.
- Option A: the template describes the files themselves, and code parses the real files.
- The post-charter planning pass stays, as part of Adaptation, with its judge. Only the pre-charter plan #1 goes (the identity-first change, P148 and D625, now on `main`).

## Intent

A workflow's template is the structure its output must follow. Websites and documents have one today: `templates/<type>/generic.json` fixes the fields of every section, and `j2_template_lib` narrows it per workflow. Every other workflow has none. In the Pulse run of 8 Dec 2026 (`j2-20261208-045110-a4a7`, output type `pulse_agent`) every one of the 19 workflows carried `how.template: "none"`, and W-1 passed on one check: `research.md` exists. A file that held only "TODO" would have passed the same way.

The owner wants Adaptation, which already plans every workflow and decides how it is checked, to write a template for each one, so code can check the inside of every file a workflow writes.

## Goals

- G1. Every planned workflow that writes files gets a template (`workflow-template/1`) for that workflow alone, written by Adaptation's planning pass.
- G2. Code lints every template, and the planning judge asks whether it is enough, before any builder runs. A template that fails goes back through the planning pass's existing revise loop.
- G3. The template becomes checks that code runs against the real files after every builder attempt. A failed check goes back to the builder through the existing retry loop.
- G4. The builder sees its template in its brief.
- G5. The run keeps every template and its results, and `how.template` names the template instead of `"none"`.

## Non-goals

- Websites and documents keep their own path (`generic.json` plus `j2_template_lib.route`). This design covers the tool path (`_run_tools`) and file workflows (`_run_artifact`).
- Reusing templates across runs (a library). Each run writes its own.
- Judging whether content is true or good. Audit and the workflow's `check: "judge"` still do that.
- Parsers for languages other than Python, or formats other than markdown, JSON, Python and plain text.
- A screen in the React app beyond the existing "Runs on" row, which shows the template's name.

## Anti-goals

- A template that passes anything. A template made only of "the file exists" rules is refused.
- A template stricter than its goal. A done test that says "one line on what changes in the plan" must not become "at most one line": the real W-1 wrote four bullets and the work was good. A maximum is allowed only where the workflow itself states one.
- A run that stops because a template could not be made. A workflow whose template still fails after the last revise round runs on its checks as today, and the run records a warning.
- Larger prompts for every agent. The template goes into the one builder brief it belongs to.

## Constraints

- `j2.py` and `j2_realization.py` are vendored: every change is a numbered overlay patch in `scripts/vendor_j2.py`, listed in `sutra_app/engine/VENDORED.md`. The identity-first change landed as P148, so this is P149 or later.
- `adaptation.md` and `builder.md` change, so the prompt goldens are re-recorded (D249).
- One decision row in `docs/DECISIONS.md` and `docs/diagram/decisions.json`. The identity-first change landed as D625, so this is D626 or later.
- No new dependency. JSON files are checked with pydantic through the field format `generic.json` already uses (`j2_template_lib.build_model`), not with `jsonschema`, which is not installed.
- Build on a branch cut from a `main` that contains the identity-first change (P148, D625; on `main` since 10 Dec 2026). That change decides what the planning pass does, and this design depends on it.

## What the identity-first change gives this design

The owner's decisions of 10 Dec 2026 for the identity-first change:

| Decision | What it means here |
|---|---|
| Plan #1, the planner before the charter, and its judge are removed | There is one plan per run, written after the charter, so templates are written once. |
| Identity writes only the what: goal, audience, rules, exact facts, done-when outcomes, plus the documents and sends the brief asks for | A template's `from` points at plan fields that come from a charter that names no type. |
| Adaptation's post-charter planning pass chooses the deliverable type and writes `item_checks` | The same pass now writes three things: the type, one check per done-when item, and one template per workflow. |
| The planning judge stays for the post-charter plan (judge scores, Adaptation revises, at most 3 rounds) | The judge is there to ask T-1 and T-2. |
| Turning the judged plan into the proposal by code, instead of Adaptation's restating call, is still open | Templates go from plan to workflow through code at registration in either case, so nothing here depends on that choice. |

`item_checks` and templates do different jobs, and both stay:

- An item check proves one done-when item of the whole run. Audit reads it.
- A template proves the files of one workflow. The builder's retry loop reads it.
- When both look at the same file, the prompt tells Adaptation that a template rule may repeat an item check but must never contradict it, for example by naming a different heading.

## Approaches

Three choices were open. The owner made all three.

1. Where the template comes from.
   - (a) A hand-written generic per kind of output, narrowed per workflow by a model, as websites work today. Every template has a floor.
   - (b) Adaptation writes each template from scratch. There is no floor, so code lints every template and the judge reviews it.
   - Chosen: (b). The planner makes a different set of workflows every run, and hand-written generics cannot keep up.
2. What the template describes.
   - (A) The files: headings, tables, JSON fields, Python names. Code parses the real files.
   - (B) A JSON reply the builder returns about its files. Cheap, but the builder can claim what its files do not hold.
   - (C) Both.
   - Chosen: (A).
3. When Adaptation writes it.
   - (i) In the post-charter planning pass: every planned workflow gets a `template` field beside its `done_test`. The judge reviews it with the rest of the plan, and the revise loop fixes it. The plan reply grows, and each revise round re-sends it.
   - (ii) One extra Adaptation call per workflow after registration. Each failure stays contained to one workflow, but nothing but code reviews the template.
   - Chosen: (i), because the planning pass stays. A second model reviewing every template is the main protection route 2 needs. The planner also holds the `research{}` block and the certainty signals, which `proposal_brief` drops before the propose call.

## The template

One `template` object per planned workflow, in the plan reply. Code saves it as `workflow_templates/<workflow id>.json` in the run folder at registration.

```json
{
  "schema": "workflow-template/1",
  "files": [{
    "path": "research.md",
    "format": "markdown",
    "rules": [
      {"rule": "heading", "text": "R-1: *", "level": 2, "from": "research"},
      {"rule": "block", "starts": "**Question.**", "within": "R-1: *", "from": "done_test"},
      {"rule": "table", "within": "Sources*", "columns": ["#", "Owner", "Page"], "min_rows": 3, "from": "research"},
      {"rule": "values_cover", "column": "Owner", "values": ["Google", "Slack", "Microsoft"], "within": "Sources*", "from": "approach"},
      {"rule": "urls", "within": "Sources*", "domains": ["developers.google.com", "docs.slack.dev", "api.slack.com", "learn.microsoft.com"], "opened_this_run": true, "from": "done_test"},
      {"rule": "contains_all", "within": "Findings", "values": ["delegation", "JWT", "history", "quota", "scope", "conversations.replies", "lookupByEmail", "StartWhenAvailable"], "from": "done_test"},
      {"rule": "heading", "text": "What changes in the plan", "level": 3, "min_lines": 1, "from": "done_test"},
      {"rule": "contains_none", "values": ["-----BEGIN PRIVATE KEY", "xoxb-"], "from": "goal"}
    ]
  }],
  "unchecked": []
}
```

The rules form a closed list, so code can check every one.

| Format | Rules |
|---|---|
| any | `contains_all`, `contains_none`, `min_words`, `urls` (allowed domains; `opened_this_run`: every URL was fetched in this run) |
| markdown | `heading` (text with `*` as a wildcard, level, optional `min_lines` / `min_words`), `block` (a paragraph that starts with given text), `table` (columns, `min_rows`), `values_cover` (a table column holds each value), `list` (`min_items`) |
| json | `fields`: the field format of `generic.json` (name, type, required, nullable, enum), validated with `j2_template_lib.build_model` |
| python | `defines` (functions and classes by name, read with `ast`), `imports_none` (modules the file must not import) |
| text | the "any" rules only |

`within` scopes a rule to the section under a heading. A maximum (`max_lines`, `max_words`, `max_items`) can sit beside the matching minimum and is subject to lint rule L6.

Every rule carries `from`: the field of the planned workflow it enforces. The fields are `goal`, `done_test`, `approach`, `research`, and `delivers: <item number>` for each done-when item the workflow delivers. `unchecked` lists what a file cannot show, such as a done-when item about behaviour ("runs daily"): `[{"from": "delivers: 33", "why": "<one sentence>"}]`. Audit reads it.

## The lint (code, no model)

It runs inside `plan_faults`, beside the existing `certainty_faults`, on every plan reply. As with any fault there, a plan with lint findings is sent back once with the findings named, and each revise round's faults are recorded and passed on.

| # | Rule |
|---|---|
| L1 | The JSON matches `workflow-template/1`, and every rule type is in the closed list. |
| L2 | Every `path` is relative and stays inside the output folder, and every file the workflow `writes` (or its `research.output`) has a file entry. |
| L3 | Every file has at least one rule beyond its own existence. |
| L4 | `done_test`, `research` (when present) and every `delivers` item are each named by a rule's `from` or by an `unchecked` entry. |
| L5 | Every `from` names a field the workflow really has. |
| L6 | A maximum is allowed only when the field in its `from` states one ("at most", "no more than", "under", "only"). |
| L7 | Every `within` heading is itself required by a `heading` rule in the same file. |
| L8 | Patterns compile, numbers are 0 or more, and `values` lists are not empty. |

## The judge's two questions

The planning judge (`judge_task`, scored as today) gets two questions for each workflow that has a template. Their weights are the designer's call, inside the existing gate of 0.80.

- T-1: Would a file that meets this template also meet the workflow's done test? This is the question code cannot answer: L4 only checks that every field is named.
- T-2: Does any rule ask for something the workflow does not ask for (an exact heading, a value, a count)?

## How it runs

1. The planning pass writes each workflow with its `template`. Code lints it and the judge scores it, and the revise loop fixes both, up to `MAX_ROUNDS` (3).
2. After the last round, a workflow whose template still fails the lint loses it. It runs on its checks as today, and the run records "W-n has no template: <last reasons>".
3. `proposal_brief` does not pass templates to the propose call, so the propose prompt does not grow. At registration (J2.e), code attaches each plan workflow's template to the workflow it became (the plan index behind its `W-<n>` id), runs L2 again against the registered `outputs`, and saves the file.
4. Code compiles every rule into one check of a new type, `file-shape` (`{"type": "file-shape", "target": "<path>", "rule": {...}}`), added to the verification of the atom whose `expected_output` names that file, or to the first atom when none does. A new pure module, `j2_file_shape.py`, runs these checks: a markdown heading reader (the same rules as `md_section`), `ast` for Python, and `build_model` for JSON.
5. The builder's brief gets a `template` key, and `builder.md` gets one line: write every file so that it meets its template.
6. After each attempt, the `file-shape` checks run with the rest. Failures go back to the builder through the existing retry (`MAX_CHECK_ATTEMPTS = 3`, then the backup model after two failed check runs, as in T2).
7. `how.template` becomes `"W-1 template v1"`. The template and its check results are kept in the run.

## Rules for the cases around it

- **Templates belong to a file path, not to a workflow.** A workflow that writes a path that already has a template (a revision, a fix row, an objection round, a reused folder) is checked against that template. A later workflow that edits a shared file such as `requirements.txt` re-runs that file's template checks.
- **Change requests** go through the planning pass's change path (`revise_task` with a change), so new workflows get templates the same way. A workflow registered by code with no plan row and a new path gets no template, as today.
- **After a failure.** The template is frozen while the builder retries. When Adaptation's failure handler (`_adaptation_atom_failed`) decides a template check is wrong, its edit makes v2, and v2 passes the lint before it is used.
- **Model choice.** A `file-shape` check never counts as a test check for `check: "code"`, so the model table of T2 does not change.
- **Outputs that are not files.** L2 asks for a file entry only for outputs that are files inside the output folder. A folder, or an output that is not a file (an email), is skipped.
- **Switch.** `J2_WORKFLOW_TEMPLATES=1` turns this on, off by default, like `J2_TEMPLATE_LIBRARY`. With it off, or in a run without realization, every run behaves exactly as today and no golden moves. The beta test sets it on.

## W-1 against its template

The template above was checked by hand against the real `research.md` of run `j2-20261208-045110-a4a7`. Every rule passes:

- the R-1 heading (line 3) and the question (line 5);
- 13 sources from Google, Slack and Microsoft, all on official domains and all fetched in the run;
- every one of the 8 topic words in Findings;
- four lines under "What changes in the plan";
- no key or token.

A file holding only "TODO" fails 7 of the 8 rules. Today the same workflow is checked once, for the file's existence.

Two of its source URLs were fetched on `api.slack.com` and cited on `docs.slack.dev`, so `opened_this_run` must accept a URL that a fetch in this run was redirected to.

## The parts

| Part | Change |
|---|---|
| `sutra_app/engine/j2_wf_template.py` (new, pure) | The `workflow-template/1` model, the lint L1 to L8, and compile-to-checks |
| `sutra_app/engine/j2_file_shape.py` (new, pure) | One function per rule type: `check(rule, path, text, fetched_urls) -> {actual, pass, evidence}` |
| `j2_realization.py` (patch) | The plan reply's `template` field, lint findings in `plan_faults`, the two judge questions, and dropping a template that fails after the last round |
| `j2.py` (patch) | Attaching templates at registration, `run_check` sending `file-shape` to `j2_file_shape`, the brief's `template` key, `how.template`, and the warning row |
| `agents/j2/adaptation.md` | A "Template" part in PLANNING: the rule list, `from`, `unchecked`, and the strictness rule, with W-1 as the example |
| `templates/builder.md`, `templates/agent/builder.md` | One line about the template |
| `artifacts/types.json` | `file-shape` joins `check_types` for the agent and notes forms |
| `tests/` | Lint cases (an empty template, an unnamed `delivers` item, a strict maximum, a path outside the folder), one test per rule type, and the W-1 fixture: the template above against a copy of the real `research.md` passes, and against a "TODO" file fails 7 rules |
| `docs/DECISIONS.md`, `docs/diagram/decisions.json` | One decision |

## Left to the builder

- The exact wording of the lint's sentences, the judge's two questions and the template part of `adaptation.md`.
- Where the fetched URLs and their redirect targets are read from (`calls.jsonl` or the receipts).
- The weights of T-1 and T-2.
- The run-folder layout of `workflow_templates/` and of the results inside receipts.
