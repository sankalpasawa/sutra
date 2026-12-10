"""A test that freezes the app's process-wide model registry does not leave it frozen for the next one (root conftest, `_a_test_leaves_the_apps_model_registry_as_it_found_it`).

`sutra_app.main.run` calls `library.freeze()`; `tests/orchestrator/test_startup.py` runs it in process. Before the fixture, whatever ran after it
saw a frozen registry: `tests/library/test_lib_records.py::test_all_does_not_freeze_the_registry_and_freeze_closes_it` failed in the order
`tests/connectors tests/orchestrator tests/library/test_lib_records.py` and passed alone. The two tests below are one pair: pytest runs a file's
tests in the order they are written, so the second one is the "next test".
"""
from sutra_app.library.registry import REGISTRY


def test_a_test_may_freeze_the_registry_the_way_the_server_does():
    assert not REGISTRY.frozen
    REGISTRY.freeze()
    assert REGISTRY.frozen


def test_the_next_test_finds_the_registry_open_again():
    assert not REGISTRY.frozen
