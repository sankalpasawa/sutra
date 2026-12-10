"""D604 (third review of its fix round, P3): `json.dumps(llm.LAST_META)` writes `{}`, because `CallMeta` keeps its record per thread and the encoder reads the unused storage of
the dict. The docstring says to dump `dict(LAST_META)`; no caller dumps it whole today, and this test is what keeps a later log line from doing so.
Made-up data only; no model."""
import json
import re
from pathlib import Path

from sutra_app.engine import llm

ROOT = Path(__file__).resolve().parents[2] / "sutra_app"
DUMPS_IT = re.compile(r"(?<![`\w])json\.dumps?\(\s*(?:[\w.]*\.)?LAST_META\b")


def test_a_whole_call_meta_dumped_as_it_is_loses_its_record_and_a_copy_does_not():
    llm.LAST_META.clear()
    llm.LAST_META.update(model="m", usd=0.5)
    try:
        assert json.dumps(llm.LAST_META) == "{}", "the trap the docstring names: this is why no code may dump it whole"
        assert json.loads(json.dumps(dict(llm.LAST_META))) == {"model": "m", "usd": 0.5}
    finally:
        llm.LAST_META.clear()


def test_no_module_dumps_the_call_meta_whole():      # a call in code; the docstring that names the trap writes it in backticks
    found = [f"{path.relative_to(ROOT)}:{n}" for path in sorted(ROOT.rglob("*.py")) for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
             if DUMPS_IT.search(line)]
    assert found == [], f"dump dict(LAST_META), not LAST_META: {found}"
