"""D751 / P245: a type's rubric is a list of {id, text}, and `fill` reached only plain strings, so builders and Audit read "The {lower} does the
one job…" (found in run records, 18 Dec). Now every string inside a list or dict is filled too."""
from __future__ import annotations

import json
import re

from sutra_app.engine import j2_types

PLACEHOLDER = re.compile(r"\{(name|label|lower|noun|sections|practice|runner)\}")


def test_an_agent_type_rubric_names_the_output_and_keeps_no_placeholder():
    m = j2_types._merged("x", entry={"name": "x", "kind": "type", "form": "agent", "label": "Slack digest"})
    assert not PLACEHOLDER.search(json.dumps(m["rubric"]))
    assert m["rubric"][0]["text"].startswith("The slack digest does the one job")


def test_every_shipped_type_comes_out_filled():
    for name in j2_types.names():
        assert not PLACEHOLDER.search(json.dumps(j2_types._merged(name), default=str)), name
