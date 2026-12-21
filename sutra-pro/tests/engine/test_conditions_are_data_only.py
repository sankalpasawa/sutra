"""SUT-57 (D597, D614; owner rule of 9 Dec 2026, nothing hardcoded): no condition decides from words in a file.

The first version of SUT-57 added a gate that read five English phrases in four file types of the files the charter lists (P116). It was withdrawn.
What stays is the older "to be confirmed" warning, a word list that already existed; this test is the ratchet that stops the list of such
conditions from growing: lists only shrink. A condition that decides a gate from words belongs in the engine's protocol (a typed field the builder
fills, D594; the receipts, D613), not in a conditions file.
"""
import json
from pathlib import Path

from sutra_app.engine import j2

CONDITIONS = Path(j2.__file__).parent / "conditions"
LEGACY_MARKER_FILES = 9      # the files that hold a nothing-to-be-confirmed condition today (agent, agent_hld, agent_lld, agent_prd, document, hld, notes, prd, website)


def all_conditions():
    for f in sorted(CONDITIONS.glob("*.json")):
        for c in json.loads(f.read_text(encoding="utf-8"))["conditions"]:
            yield f.name, c


def test_the_only_condition_that_reads_words_is_the_legacy_one():
    holders = {name for name, c in all_conditions() if "markers" in c}
    assert all(c["check"] == "nothing-to-be-confirmed" for _, c in all_conditions() if "markers" in c)
    assert len(holders) <= LEGACY_MARKER_FILES, sorted(holders)


def test_no_condition_names_a_list_of_file_extensions():
    assert [(n, c["id"]) for n, c in all_conditions() if "extensions" in c] == []


def test_a_warning_is_not_a_gate_when_it_reads_words():
    """The word list that is left only warns; a gate decides from structure (checks, receipts, a field the builder fills)."""
    assert [(n, c["id"]) for n, c in all_conditions() if "markers" in c and c.get("gate")] == []


def test_the_folder_checks_are_the_engines_own():
    assert "no-placeholder-files" not in j2.FOLDER_CHECKS
    assert set(j2.FOLDER_CHECKS) == {"charter-files-present", "test-passed", "inside-folder", "charter-fields-present", "html-renders"}      # html-renders: D780
