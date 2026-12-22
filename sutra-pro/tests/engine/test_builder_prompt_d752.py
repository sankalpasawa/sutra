"""D752 / P246: a builder's prompt held the charter's items up to five times and the five functions' department rules (team.md); in
pulse-slack-23 the charter was 38% of a 78k-character builder prompt and the workflow's own task 2%. Now: the items once, numbered, the
code checks of the items its workflow covers, and its own role file only. Made-up run: no network, no model."""
from test_builder_retry_sut77 import _build
from test_engine_patches import FT, j2ft  # noqa: F401

ONE, TWO = "The digest lists at most 10 threads", "The DM goes to each recipient once"


def test_the_builder_charter_has_each_item_once_and_only_its_own_checks(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261218-120000-d752")
    run.goal = {"statement": "Pulse Lite", "done_when": [ONE, TWO], "charter_items": [ONE, TWO], "core_items": [ONE, TWO],
                "item_checks": {ONE: {"type": "test-passed"}, TWO: {"type": "file-exists"}}, "facts": ["Testlify"]}
    c = run._builder_charter({"covers": [2]})
    assert c["done_when"] == [{"item": 1, "criterion": ONE}, {"item": 2, "criterion": TWO}]
    assert c["item_checks"] == {TWO: {"type": "file-exists"}}
    assert "charter_items" not in c and "core_items" not in c and c["facts"] == ["Testlify"] and c["statement"] == "Pulse Lite"


def test_a_builder_prompt_carries_no_repeated_lists(j2ft, tmp_path, monkeypatch):
    _, _, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": False, "blocked_reason": None, "write": True}])
    assert '"charter_items"' not in prompts[0] and '"core_items"' not in prompts[0]


def test_a_builder_system_prompt_has_its_role_and_not_the_department_rules(j2ft):
    j2ft.add_workflow_agent("W-1")
    role = "Workflow agent for a test: write the files your workflow lists."      # D795: a builder's role is its output's builder text (_builder_for); agents/j2/builder.md went
    assert "Department rules" not in j2ft.system_prompt("W-1", "{}", role) and role in j2ft.system_prompt("W-1", "{}", role)
    assert "Department rules" in j2ft.system_prompt("identity", "{}")
