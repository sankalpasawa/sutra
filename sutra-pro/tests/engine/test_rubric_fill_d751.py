"""D751 / P245: a type's rubric is a list of {id, text}, and `fill` reached only plain strings, so builders and Audit read "The {lower} does the
one job…" (found in run records, 18 Dec). Now every string inside a list or dict is filled too."""
from __future__ import annotations

import json
import re

from sutra_app.engine import j2_types

PLACEHOLDER = re.compile(r"\{(name|label|lower|noun|sections|practice|runner)\}")


# D780: test_an_agent_type_rubric_names_the_output_and_keeps_no_placeholder retired: rubrics are the one path's (j2_types.GENERIC_RUBRIC), filled per run; there is no type whose rubric a form fills (D780)


# D780: test_every_shipped_type_comes_out_filled retired: rubrics are the one path's (j2_types.GENERIC_RUBRIC), filled per run; there is no type whose rubric a form fills (D780)


