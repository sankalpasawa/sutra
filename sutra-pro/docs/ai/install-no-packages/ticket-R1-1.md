# Ticket note: R1-1 (not this branch)

A selection of tests in `tests/engine/test_engine_patches.py` can start the machine's real pip against the package index and write under `~/.j2`. It is in the code before this branch too (origin/main 50f5e292) and is not about D473. Found while this branch was built (implementation.md, "Incident") and confirmed by reading in review round 1 (review.md, R1-1).

- Where: `tests/engine/test_engine_patches.py`, the fixture `fresh_j2` (60-62) and the fixtures `j2ft` (1307) and `j2env` (4412) that use it.
- What happens: `fresh_j2` removes every `J2_` variable when it starts. When a module fixture that uses it is set up after `j2env`, `J2_RUN_PYTHON` and `J2_DATA_DIR` are gone for the tests that follow. The installing tests then use the real Python, `~/.j2/envs` and the real pip.
- How it shows: `scripts/py -m pytest tests/engine/test_engine_patches.py -k "p42 or p47 or p48 or d469"`. Do not run it: it asks the package index for the made-up package of the tests. `--setup-plan` shows the order without running anything.
- Not affected: the whole file in its own order (`j2env` is set up last), and so the gate.
- Wanted: no selection or order of these tests can reach a real interpreter, the default data folder or the network.
- First step: a test that sets the fixtures up in the bad order and shows the two variables gone, with a spy in place of every process start.
