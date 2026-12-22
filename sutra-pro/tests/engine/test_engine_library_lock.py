"""P10 (work package E1): the template library's index lock. D785 (F1): the template library is deleted, its read side too, so
every test of its lock is retired. The library lock that stays is artifact_store's own (tests/engine/test_artifact_store.py)."""

# D785: test_two_processes_storing_different_templates_keep_both_index_entries retired: the template library and its lock went (F1)
# D785: test_the_lock_file_lives_in_the_library_and_is_private retired: the template library and its lock went (F1)
# D785: test_the_same_process_can_store_twice_in_a_row retired: the template library and its lock went (F1)
# D785: test_store_gives_up_with_library_busy_after_the_wait retired: the template library and its lock went (F1)
# D785: test_a_wait_that_ends_in_time_succeeds retired: the template library and its lock went (F1)
# D785: test_the_lock_is_released_when_the_write_fails retired: the template library and its lock went (F1)
# D785: test_library_busy_is_a_runtime_error_and_lock_wait_is_30_seconds retired: the template library and its lock went (F1)
# D785: test_the_library_lock_is_taken_by_store_alone_and_never_nested retired: the template library and its lock went (F1)
# D785: test_no_function_that_writes_the_index_runs_outside_the_lock_unless_it_is_a_developer_tool retired: the template library and its lock went (F1)
