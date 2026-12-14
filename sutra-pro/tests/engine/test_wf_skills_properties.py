"""D638: the skill lifecycle's properties, checked on every reachable state of a small model (scripts/skill_lifecycle_check.py), and the
check shown to fail: with a defect planted in the engine's own gate, the checker says FAIL and names the kind."""
import importlib.util
from pathlib import Path

import pytest

from sutra_app.engine import wf_skills

CHECK = Path(__file__).resolve().parents[2] / "scripts" / "skill_lifecycle_check.py"


@pytest.fixture(scope="module")
def checker():
    spec = importlib.util.spec_from_file_location("skill_lifecycle_check", CHECK)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_every_property_of_the_skill_lifecycle_holds(checker, capsys):
    assert checker.check() == 0
    out = capsys.readouterr().out
    assert [line.split()[0] for line in out.splitlines()[:6]] == ["PASS"] * 6 and "EXHAUSTIVE over the model" in out


def test_the_check_fails_when_a_dropped_skill_is_handed_out(checker, capsys, monkeypatch):
    real = wf_skills.handout

    def leaky(name, lib=None):      # the planted defect: the gate forgets that a skill was dropped
        rec = wf_skills.read(name, lib)
        s = wf_skills.text(name, None, lib) if rec is not None else None
        if rec is None or s is None or rec["status"] != wf_skills.DROPPED:
            return real(name, lib)
        meta, body = wf_skills.parse(s)
        return {"name": rec["name"], "version": rec["version"], "status": "provisional", "description": meta.get("description", ""),
                "body": body, "sha": wf_skills.sha_of(s)}
    monkeypatch.setattr(wf_skills, "handout", leaky)
    assert checker.check() == 1
    assert "FAIL invariant: handout gives a text for a skill that is dropped" in capsys.readouterr().out
