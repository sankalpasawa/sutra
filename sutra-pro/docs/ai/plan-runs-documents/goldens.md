# Prompt goldens re-recorded (D472, P56)

Recorded with `scripts/py scripts/record_engine_golden.py --source <ee659fb5 extraction> --engine --out-dir tests/engine/golden` for brewlab_fixes0, brewlab_fixes1, realization, template_library and agent_answer. In every file only Adaptation's system digest changed (adaptation.md: lines 25, 87 and 129). The calls, outcome and spend are unchanged.

| old system digest | new |
|---|---|
| 36cf5c34c7e9 | 1201886f775a |
| 47aa3954556e | 601db790a6b4 |
| 4e1585b5eaa4 | fed1572fe459 |
| fee9e608f7c1 | 66adfcf25284 |

prd and design_docs are not re-recorded: they were red at the baseline (D457's eleven-section PRD), and the recorder now runs them as old runs (tests/engine/legacy_chain.py).
