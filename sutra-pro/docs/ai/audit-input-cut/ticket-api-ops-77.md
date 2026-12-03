# Ticket note: a test in `tests/ops/test_api_ops.py` fails when the temp folder's number holds "77" (not this branch)

`test_the_engine_settings_source_is_defaults_then_the_file_then_the_environment` fails now and then on main. It is a fault of the test, not of the code it tests, and it is not changed by D476 (P58). Found while this branch's gate was compared with main's baseline.

- What: the test writes `{"budget": 77, "fixes": 1}` into `engine.json` and then asserts that the answer of `/api/ops/info` holds no value of the file: `assert "77" not in json.dumps(found)`. The answer also holds the path of the file, which is inside pytest's temp folder. When that path holds "77" the assertion fails, although no value leaked.
- Where: `tests/ops/test_api_ops.py:108-117`; the assertion is `:114`.
- How it was seen: the full gate on origin/main ff2ff094 ran in the temp folder `pytest-477` and the test failed with `'77' is contained here: ...a/pytest-477/test_the_engine_settings_sourc0/data/engine.json", "file_exists": true, "fields": ["budget", "fixes"], "env": [], "problem": ""}`. The gate of this branch, on the same code for this test, ran under another number and the test passed. The gate on 70908c5a passed it too. Logs: `~/Downloads/sutra-run-blockers-logs/main_baseline_ff2ff094.log` and `b1_gate_final.log`.
- How often: whenever the number of the pytest run on the machine, or any other part of the temp path, holds "77" (pytest counts up and keeps the last three folders, so about one run in 50 by the number alone).
- Smallest fix: a value no path can hold by chance, and a check of the fields that could carry a value instead of the whole answer. For example write a budget such as `918273645` and assert it is not in `json.dumps(found)`; or assert on `found["fields"]`, `found["env"]` and `found["problem"]` only. One line of the test; no code change.
- Why not here: this branch is about Audit's input (bug B1). The test and the code it tests are untouched by it.
- Effect on comparing gates: a gate that differs from its baseline only by this name is not a regression and not a fix.
