# Document-stage hardcoding map: Sutra Pro, origin/main 50f5e292 (2026-12-01)

Paths are relative to `sutra-pro/sutra_app/engine/` unless another path is given.
Fate: DEL = delete once plan workflows run; GEN = generalize; KEEP = still valid per workflow.

## 0. Constraint
- `j2.py` is vendored. D13 (docs/DECISIONS.md:99) says every change must be a numbered patch in `scripts/vendor_j2.py`. Hashes are in `VENDORED.md` and checked by `tests/engine/test_engine_vendor.py:149`.
- These patches anchor on stage code: P7, P14, P30, P51, P52, P54 and P55.
- `tests/engine/legacy/j2_flow_test.py` is pinned by sha256 (`legacy/EXPECTED.json`).

## 1. Where the judged plan is thrown away
| line | what |
|---|---|
| j2.py:5940 | `_deliverables` calls `plan_goal(types=...)`. This makes the plan with 22 workflows. |
| j2.py:5949 | The whole plan is saved to `deliverables.json` only. |
| j2.py:5965 | Only `r["deliverables"]` (type names) is returned. `sends` and `new_types` are also kept. Workflows, stages, zones, experiment, research and open facts are dropped. |
| j2.py:6246-6261 | `_stage_needs` is the only read-back: it uses `serves`/`inputs_from`, and only when a stage is dropped. |
| j2.py:8801-8857 | Website path: `_realization_plan` calls `plan_goal` a **second** time, per charter. That second plan is the one executed, so the first plan is discarded for every run type. |

## 2. The hardcoded document stage (j2.py)
| line | symbol | what | fate |
|---|---|---|---|
| 5879-5920 | `_plan_stages` | `stages = docs + deeds + site` (5911); "Ask for a PRD, HLD or LLD" (5903); with no docs, only `site[0]` is built (5905-5908) | DEL |
| 4275-4282 | `_auto_reuse_pick` | same docs+deeds+rest ordering | GEN |
| 4502-4550 | `_apply_output` | `self.doc` = form has a template; run-level, not per workflow | GEN |
| 5985-6070 | `stage_kind`, `_stage_artifacts`, `_next_stage`, `_stage_cost`, `_advance` | stage chain; `stage-<kind>.json`, `documents.json` | DEL/GEN |
| 6072-6130 | `_stage_gate` | funds the chain in order | DEL |
| 6172-6323 | `_stage_decision`, `_removable`, `_stage_needs`, `_drop_stages`, `_hear_stages`, `_stages_finished` | stage add/drop/ship; "design documents are ready" | GEN |
| 6325-6371 | `_begin_stage` | resets state per doc; charter = `stage_goal`; LLD = blueprint | DEL |
| 6373-6465 | `_folder_stage_goal`, `_deed_stage` | folder/send read "the last document" | GEN |
| 6467 | `GOAL_TAGS` | prd/hld/lld | DEL |
| 3331-3357 | `stage_goal` | charter from template: one item per section, "traceable to the PRD" | DEL |
| 3447-3474 | `doc_plan_data` | Adaptation task: "group template sections into workflows" | DEL |
| 9191-9216, 9397-9508 | `_mock_doc_plan`, `_blueprint_plan`, `_lld_gaps`, `_doc_first_plan`, `_doc_plan_gaps` | one workflow per section; every section written exactly once | GEN |
| 8394-8768 | `_turn_adaptation` | 8638 doc task vs 8645 realization branch | GEN |
| 8793-8799 | `_realization_applies` | `not self.doc and not self.blueprint` | GEN |
| 8863-8865 | `_change_applies` | `not self.doc` | GEN |
| 9632-9635 | `_file_wf` | realization and not doc → artifact | GEN |
| 10081-10158 | `_agree`, `_unwritten_sections` | re-asks for unwritten sections | GEN |
| 7102-7109 | `_identity_intake` | for hld/lld, code's `stage_goal` replaces Identity's items | DEL |
| 7735-7925 | `_goal_done`, `_identity_limit`, `_identity_hears_requester` | next stage, later stages, "Stop the whole run" | GEN |
| 11496-11811 | `_build_workflow` | doc assembly into the run's single `self.out` | GEN |
| 12508-12602 | `_hld_summary`, `_dep_sections`, `_page_context`, `_chain_edges` | prd/hld hardcoded | GEN/DEL |
| 12816-12920 | `_board_doc_update` (prd → Identity), `_write_doc` (lld blueprint) | | GEN |
| 13177-13361 | `DOC_ASKS`, `_revise_lld`, `_lld_owner_note` | lld→hld→prd | DEL/GEN |
| 13387-13469 | `_doc_prompt`, `_content_inputs` | "documents before this one" | GEN |
| 13706, 13862-13870 | `_template_need`, `_artifact_docs` | ("prd","hld","lld"); types.json order | GEN |
| 14381-14417 | `_lld_compare`, `_chain_record` | prd→hld→lld→atoms | GEN |
| 14839-14925 | `_write_summary` | `design_documents`, `chain.json` | GEN |
| 3143-3230 | `parse_hld`, `parse_lld`, `doc_agent_output` | prd/hld/lld by name. Bug: any other document without id prefixes is labelled lld. | GEN → `template_agent_output` |
| 2279-2348, 2850-2938, 3237-3303 | conditions, LLD slice/check, mocks | prd/hld/lld section defaults | GEN |

## 3. Prompt-side steering (the planner is pushed toward documents)
| file:line | text |
|---|---|
| agents/j2/adaptation.md:87 | DELIVERABLES: "e.g. the HLD before the LLD", new type = "its sections in order and its file" |
| agents/j2/adaptation.md:129 | "For a document output (PRD, HLD, LLD), the workflow that writes the section delivers it" |
| agents/j2/adaptation.md:25 | `sections:` in the proposal shape |
| agents/j2/stages.json:19 | engineering output "Architecture (HLD + LLD)" |
| agents/j2/stages.json:21 | build "one section per workflow" |
| j2_realization.py:558-571 | `DELIVERABLES_FMT` (sections, file); `serves` must be a type |
| j2_realization.py:301-328 | `deliverable_faults`: `serves` ∈ deliverables; R4 every deliverable served; `needs` order |
| j2_realization.py:276-286 | `type_list`: `needs` only for the document form |
| j2_realization.py:638-651 | `types_text`: sends are of "a finished document" |
| j2_realization.py:1193-1214 | `deliverable_mocks`: offline mock chains types |
| j2_realization.py:1053-1070 | `proposal_brief`: drops `serves` and `research` |

## 4. Type and template layer
- `artifacts/types.json` lists the document-form deliverables: prd, hld, lld, business_report, agent_prd, agent_hld, agent_lld. `agent_hld` depends on agent_prd, and `agent_lld` on both.
- `templates/<type>/generic.json` holds the fixed sections.
- `j2_types.py:20-21, 69-184, 296-308, 389-568` handle the document form, sections, `named()` (docs before pages) and the create rules.
- Rates: `agents/j2/rates.json:13-17` `rates_prd` (doc_section, requirements_section); `types.json:39-40` plus per-type `section_parts`.
- Sends: `j2_send.py:179-186, 238-269` build from "a finished document".
- Artifacts: `j2_artifacts.py:86-97, 582-687, 839-856`; `j2_artifact_lib.py`.
- Rendering only: `doc_reader.py` section names.
- `operating_design` and `pulse_agent` are not in the repo. The planner made them as local new types.

## 5. Outside the engine core (readers of documents.json, stage-*.json, docset)
- views.py: 119-134, 240-246, 399-424, 604-638, 677-723
- rehydrate.py: whole chain restore (4-41, 254-412)
- j2_story.py, j2_studio.py, j2_map.py, j2_server.py, j2_artifacts.py, j2_template_lib.py (run templates are stage-ordered)
- port.py:34; connectors/policy.py:104-113
- api/commands.py, api/settings.py, host/loop.py, host/export.py
- spec.py, ops/exporter.py, library/records.py, library/wire.py, library/templates.py
- UI: ui/pages/j2_ui.html (DOC_KINDS prd/hld/lld, docset links), ui/static/js/result_view.js, output_pick.js

## 6. Tests touching it (approximate counts)
| file | count |
|---|---|
| test_run_blockers.py | ~45 |
| test_engine_patches.py | ~21 |
| test_engine_rehydrate_chain.py | 16 |
| test_agent_docs.py | 13 |
| test_engine_views.py | 7 |
| other files | ~30 |

Also affected:
- prompt goldens `prompts_prd.json` and `prompts_design_docs.json`;
- legacy `j2_flow_test.py` blocks docs_*, stages, doc_unchanged and run_templates.

## 7. Decisions built on it
D13, D21, D128, D129, D139, D146, D164, D165, D166, D168, D172, D186, D177, D182, D183, D185, D187, D193, D247, D429, D433, D457, D458, D470, D471.

## 8. Flags
| flag | default |
|---|---|
| J2_REALIZATION | on |
| J2_RUN_TEMPLATES | off |
| J2_OUTPUT | start-page pick |
| J2_CHANGE | off; doc runs excluded |
