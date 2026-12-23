"""D646 (P167): the realization plan's rule for outputs and checks comes from the run's own form. Before, every run's planner was
told "outputs: index.html when it builds part of the site" and to use the document check types (heading-present,
section-not-empty), which the agent form refuses, and never test-passed, the check that proves code. Made-up run; no model."""
from test_engine_patches import inbox_run, j2ft, mock_mode  # noqa: F401


def test_p167_a_folder_run_is_told_its_files_and_its_own_check_types(inbox_run):
    rule = inbox_run._real_outputs_rule()
    assert inbox_run.folder
    assert "index.html" not in rule and "site" not in rule, rule      # D840: heading-present is a check of the one path (one markdown file)
    for t in inbox_run.out["check_types"]:
        assert t in rule
    assert "test-passed" in rule or "test-passed" not in inbox_run.out["check_types"]


# D840: test_p167_a_page_run_keeps_the_old_rule retired: no run builds a page form (D840)


