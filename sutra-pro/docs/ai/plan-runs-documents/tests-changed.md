# Existing tests changed by plan-runs-documents (D472, P56)

| test | why |
|---|---|
| `test_agent_docs.py::test_the_planner_can_tell_the_website_documents_from_the_agent_ones_by_their_labels` | the planner is offered no document type now; the labels are read from `j2_types.info` (old runs still resolve them) |
| `test_engine_api_settings.py::test_output_types_are_the_data_in_file_order_with_the_datas_labels_and_a_pin_flag` | pin rule: a document type is pinned only when a host owns it |
| `test_engine_api_settings.py::test_a_type_the_data_gains_is_a_choice_with_no_code_change` | a new type is made in the agent form; a new document type is refused |
| `test_engine_patches.py::test_p17_with_the_store_set_create_writes_under_it_and_nothing_under_the_package` | the store test makes an agent-form type; the template file assert went with the document form |
| `test_engine_patches.py::test_p17_a_held_lock_gives_a_value_error_and_writes_nothing` | the same, agent form |
| `test_engine_patches.py::test_p17_two_threads_creating_different_types_lose_neither` | the same, agent form; no template files to check |
| `test_run_blockers.py::test_p54_send_prompt_rule_and_plain_fmt` | the send rule says "a finished file", not "a finished document" (P56) |
| `test_engine_patches.py` fixture `j2hp` | the replayed run made a document type before D472; the fixture makes it with the refusal lifted |
| `test_engine_views.py` fixture `w` | its PRD run is an old run: built with `legacy_chain.restore` |
| `test_lib_records.py` harness scenario `prd` | its PRD run is an old run: plans with `legacy_chain` |
| `test_plan_runs_documents.py::test_p56_rows_same_file_two_workflows` | one row per file with a writes history (the map keys on one row per file) |
| `test_engine_views.py::test_catalog_is_the_one_global_library_and_does_not_read_the_run` | the catalog also carries `library_artifacts` (D472) |
| `test_engine_views.py::test_the_library_views_also_point_j2s_runs_folder_at_the_asking_teams_runs_and_put_it_back` | the catalog body also has `library_artifacts` |
| `test_engine_project.py::test_p14_a_single_output_is_never_swapped_for_the_documents_the_brief_names` | D472: a website run with named documents keeps its output; the documents are files |
| `test_engine_project.py::test_a_website_run_and_a_prd_run_made_by_the_host_get_no_extra_row` | its PRD run is built as an old run (`legacy_chain`) |
| `test_engine_project_followup.py::test_a_run_that_does_not_continue_another_has_no_earlier_result_in_any_prompt` | D473: the run picks project work explicitly (no word chooses it) |
| `test_rehydrate_any_output.py` first run | D473: picks project work explicitly |
| `test_engine_deliverable.py` project runs | D473: pick project work explicitly (`PROJECT`) |
| `test_named_project_two_runs.py` first run | D473: picks project work explicitly |
| `test_engine_api_settings.py::test_output_types_are_the_data_in_file_order_with_the_datas_labels_and_a_pin_flag` | D472: the notes form is a form of the data |
| `test_engine_host_run_template.py::test_a_project_run_never_takes_a_run_template_even_when_one_is_named` | D473: picks project work explicitly |
