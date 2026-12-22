"""The app names no output type (J2 sync 5, D165 to D168; widened by J2 sync 6, D188): types are data, so every Python file of the engine layer and
the library holds no quoted type name and no `OUTPUTS` table. Not in the list: tests, and the vendored J2 files (the 19 code modules of
`scripts/vendor_j2.py`, whose data trees `agents/`, `conditions/`, `templates/`, `artifacts/`, `seed/` hold no Python of the app).

The names are the four of J2's own types and the ones that the app has met: `website`, `prd`, `hld`, `lld`, `document`, `project`, `business_report`, and the
agent documents `agent_prd`, `agent_hld`, `agent_lld` (D591: the host holds no list of the retired ones; a pin the registry does not have is dropped).
Where a literal has an owner, the owner is named here with the reason, and the test fails if the owner stops needing it:

    capabilities/project.py   `project`: the capability's own type, defined once as `TYPE` (D128); everything else reads `project.TYPE`
    forms.py                  `document`: J2's form word, defined once as `DOCUMENT`, with `is_document()` (D168)
    artifact_store.py         `document`: the key of a workflow_artifacts.jsonl line that marks a named document, defined once as
                              `NAMED_DOC_KEY` (D472); not a type
"""
import re
from pathlib import Path

import pytest

ENGINE = Path(__file__).resolve().parents[2] / "sutra_app" / "engine"
APP = ENGINE.parent
VENDORED = frozenset(("j2.py", "j2_agent.py", "j2_agent_models.py", "j2_agent_views.py", "j2_artifact_lib.py", "j2_artifact_models.py", "j2_artifacts.py",
                      "j2_board.py", "j2_change.py", "j2_check.py", "j2_map.py", "j2_realization.py", "j2_rules.py", "j2_schema.py", "j2_send.py",
                      "j2_story.py", "j2_studio.py", "j2_template_lib.py", "j2_types.py"))
FILES = sorted(p for base in (ENGINE, APP / "library") for p in base.rglob("*.py") if not (p.parent == ENGINE and p.name in VENDORED))
NAME = re.compile(r"""["'](website|prd|hld|lld|document|project|business_report|agent_prd|agent_hld|agent_lld)["']""")
TABLE = re.compile(r"\bj2\.OUTPUTS\b|\bOUTPUT_NAMES\b|\bSTAGE_WORDS\b")

OWNERS = {                                               # file (relative to sutra_app/) -> {literal: how many times it may be spelled}
    "engine/capabilities/project.py": {"project": 1},     # TYPE = "project"
    "engine/forms.py": {"document": 1},                   # DOCUMENT = "document"
    "engine/artifact_store.py": {"document": 1},          # NAMED_DOC_KEY = "document" (D472): a record key, not a type
}


def rel(path: Path) -> str:
    return path.relative_to(APP).as_posix()


def spelled(path: Path) -> dict:
    found: dict = {}
    for name in NAME.findall(path.read_text(encoding="utf-8")):
        found[name] = found.get(name, 0) + 1
    return found


@pytest.mark.parametrize("path", FILES, ids=rel)
def test_no_quoted_type_name_and_no_type_table(path):
    text = path.read_text(encoding="utf-8")
    assert not TABLE.search(text), f"{path.name} reads a table of types"
    allowed = OWNERS.get(rel(path), {})
    for name, count in spelled(path).items():
        assert count <= allowed.get(name, 0), f"{path.name} spells the type or form name {name!r} {count} time(s); allowed {allowed.get(name, 0)}"


def test_the_list_covers_the_files_the_design_names():
    names = {p.name for p in FILES}
    assert {"views.py", "spec.py", "runlist.py", "loop.py", "settings.py", "commands.py", "select.py", "project.py", "forms.py", "rehydrate.py",
            "records.py", "finish.py", "registry.py"} <= names      # D785 (F1): library/templates.py went with the template library
    assert not VENDORED & {p.name for p in FILES if p.parent == ENGINE}, "the vendored modules are outside the list"


def test_every_owner_still_spells_what_it_owns_exactly_that_often():
    for file, owned in OWNERS.items():
        assert spelled(APP / file) == owned, f"{file}: an owner that no longer needs its literal must give it up (or one that needs more must say why)"
