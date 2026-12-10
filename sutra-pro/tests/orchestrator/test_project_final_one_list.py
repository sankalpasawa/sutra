"""D611 said `PROJECT_FINAL` is the one list of the statuses a project has ended in, but the projector kept a tuple of its own (second review of 0.17.4).
No Python module of the orchestrator holds a second list of exactly those four statuses; SQL text is not a list (a status in a query is a column's value)."""
import ast
from pathlib import Path

from sutra_app.orchestrator.models import PROJECT_FINAL, PROJECT_STATUSES

ROOT = Path(__file__).resolve().parents[2] / "sutra_app"


def test_the_ended_statuses_are_a_subset_of_the_project_statuses_in_their_order():
    assert PROJECT_FINAL == ("done", "done_with_open_items", "stopped", "failed") and set(PROJECT_FINAL) <= set(PROJECT_STATUSES)


def test_no_module_keeps_its_own_collection_of_exactly_the_ended_statuses():
    own = []
    for path in sorted(ROOT.rglob("*.py")):
        if path.name == "models.py" and path.parent.name == "orchestrator":
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, (ast.Tuple, ast.List, ast.Set)) and all(isinstance(e, ast.Constant) and isinstance(e.value, str) for e in node.elts):
                if {e.value for e in node.elts} == set(PROJECT_FINAL) and len(node.elts) == len(PROJECT_FINAL):
                    own.append(f"{path.relative_to(ROOT)}:{node.lineno}")
    assert own == [], f"use models.PROJECT_FINAL instead of a second list: {own}"
