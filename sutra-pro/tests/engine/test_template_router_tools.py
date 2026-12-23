"""P144 (D624), P270 (D782) on the one path (D840, D841): the template router runs on the tools path, and no name is mapped to a template.

1. `j2_types.template_artifact`: a host output's own template; any other output, with builder tools, the goal generic; without tools none,
   with the reason. A deliverable named like one of the library's presets (website) still takes the goal generic: a name never picks a
   preset (D840).
2. An offline run of the one path (builder tools on) with the template library: the router runs once per workflow, every builder's task
   carries the YOUR TEMPLATE block of a goal template (it opens with the settings file's goal brief), templates.json records each decision,
   and the library reads the file. With the library off, no builder gets a block and no templates.json is written.
3. An output with no template: no block, no decision, one `no_template` row per workflow with the reason.
4. No hard-coding: the template-picking code spells no output name of the library's presets.

The one-path test of types.json's mappings (D782) is retired with types.json (D840): there is no registry to map a type in.
"""
import ast
import copy
import inspect
import json
import os
import textwrap
from pathlib import Path

import pytest

from test_engine_patches import fresh_j2
from test_one_path_d840 import BRIEFS, NAMES, _run

NO_TEMPLATE_WHY = "test: no template for this output"


# ---- 1. what a run's builders follow ------------------------------------------------------------------------------------------
def test_a_host_output_with_its_own_template_uses_it(tmp_path, monkeypatch):
    from sutra_app.engine import j2_types
    own = tmp_path / "own.generic.json"
    own.write_text(json.dumps({"templates": []}), encoding="utf-8")
    monkeypatch.setitem(j2_types.HOST, "hostout", {"entry": {"template": str(own)}})
    assert j2_types.template_artifact("hostout", goal=True) == ("hostout", "hostout has its own template")
    assert j2_types.template_artifact("hostout")[0] == "hostout"


@pytest.mark.parametrize("name", ["folder", "photo_renamer", "website", "design", ""])
def test_any_other_output_gets_the_goal_template_on_the_tools_path_and_none_without_tools(name):
    from sutra_app.engine import j2_types
    kind, why = j2_types.template_artifact(name, goal=True)
    assert kind == j2_types.GOAL and "its template comes from the library or from the workflow's goal" in why
    kind, why = j2_types.template_artifact(name)
    assert kind is None and "a goal template needs builder tools" in why


def test_no_goal_template_file_gives_none_with_the_reason(tmp_path, monkeypatch):
    from sutra_app.engine import j2_types
    monkeypatch.setattr(j2_types, "TEMPLATES_DIR", str(tmp_path / "none"))
    monkeypatch.setattr(j2_types, "LOCAL_LIBRARY_DIR", str(tmp_path / "none2"))
    kind, why = j2_types.template_artifact("photo_renamer", goal=True)
    assert kind is None and "there is no goal template" in why


def test_the_goal_generic_is_one_work_section_with_no_html():
    from sutra_app.engine import j2_template_lib, j2_types
    gen = j2_template_lib.generic(j2_types.GOAL, "Work")
    assert gen is not None and gen.section == "Work"
    names = [f.name for f in gen.fields]
    assert names[:3] == ["purpose", "facts_used", "assumptions"] and "html" not in names


# ---- 2 and 3. offline runs ----------------------------------------------------------------------------------------------------
def _templates(run):
    p = Path(run.dir) / "templates.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


def _builders(run):
    calls = [json.loads(x) for x in (Path(run.dir) / "calls.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    return [c for c in calls if str(c.get("fn") or "").startswith("W-")]


def _library_reads(tpl):
    from sutra_app.library.templates import TemplatesFile
    return TemplatesFile.model_validate(tpl)


@pytest.fixture(scope="module")
def lib_runs(tmp_path_factory):
    """The script brief and a run that declares "website", each with the template library on."""
    base = tmp_path_factory.mktemp("tpl-lib")
    with fresh_j2(base, J2_TYPES_DIR=base / "types", J2_TEMPLATE_LIBRARY="1") as mod:
        mp = pytest.MonkeyPatch()
        try:
            yield mod, {"script": _run(mod, base, mp, BRIEFS["script"], 31, NAMES["script"]),
                        "website": _run(mod, base, mp, BRIEFS["page"], 32, ("website", "Website"))}
        finally:
            mp.undo()


@pytest.mark.parametrize("kind", ["script", "website"])
def test_every_builder_of_the_one_path_follows_a_goal_template(lib_runs, kind):
    mod, runs = lib_runs
    run = runs[kind]
    assert run.outcome and run.outcome.startswith("Done"), run.outcome
    tpl = _templates(run)
    builders = _builders(run)
    assert builders and tpl, "the router ran"
    assert {d["workflow"] for d in tpl["decisions"]} == {c["fn"] for c in builders}
    assert all(d["artifact"] == "goal" and d["section"] == "Work" and d["template"] and d["version"] for d in tpl["decisions"])
    assert all(d["action"] in ("reused", "extended", "created", "generic") for d in tpl["decisions"])
    assert "no_template" not in tpl
    brief = mod.j2_template_lib.settings()["goal"]["brief"]
    by = {d["workflow"]: d for d in tpl["decisions"]}
    for c in builders:
        block = c["prompt"].split("\nYOUR TEMPLATE: ", 1)[1]
        d = by[c["fn"]]
        assert block.startswith(f"{d['template']} v{d['version']} ({d['action']}), for Work. {brief} You write files, not a JSON reply.\nFIELDS")
        assert "\n- purpose* (string): " in block and "html field" not in block
    _library_reads(tpl)


def test_with_the_library_off_no_builder_gets_a_template(tmp_path):
    with fresh_j2(tmp_path, J2_TYPES_DIR=tmp_path / "types") as mod:
        mp = pytest.MonkeyPatch()
        try:
            run = _run(mod, tmp_path, mp, BRIEFS["plan"], 33, NAMES["plan"])
        finally:
            mp.undo()
    assert run.outcome and run.outcome.startswith("Done"), run.outcome
    assert not any("YOUR TEMPLATE" in c["prompt"] for c in _builders(run))
    assert _templates(run) is None


def test_an_output_with_no_template_gets_none_recorded(tmp_path):
    with fresh_j2(tmp_path, J2_TYPES_DIR=tmp_path / "types", J2_TEMPLATE_LIBRARY="1") as mod:
        mp = pytest.MonkeyPatch()
        mp.setattr(mod.j2_types, "template_artifact", lambda name, path=None, goal=False: (None, NO_TEMPLATE_WHY))
        try:
            run = _run(mod, tmp_path, mp, BRIEFS["script"], 34, NAMES["script"])
        finally:
            mp.undo()
    builders = _builders(run)
    tpl = _templates(run)
    assert builders and not any("YOUR TEMPLATE" in c["prompt"] for c in builders)
    assert tpl["decisions"] == []
    rows = tpl["no_template"]
    assert {r["workflow"] for r in rows} == {c["fn"] for c in builders}
    assert all(r["action"] == "none" and r["reason"] == NO_TEMPLATE_WHY and r["output"] for r in rows)
    _library_reads(tpl)


def test_the_library_refuses_a_none_row_without_its_reason():
    from pydantic import ValidationError
    good = {"schema": "template-library/1", "library": "x",
            "no_template": [{"workflow": "W-1", "output": "shop", "action": "none", "reason": "r"}]}
    _library_reads(good)
    bad = copy.deepcopy(good)
    del bad["no_template"][0]["reason"]
    with pytest.raises(ValidationError):
        _library_reads(bad)


# ---- 4. no hard-coding --------------------------------------------------------------------------------------------------------
def _picking_code():
    """The functions that choose a workflow's template, as (label, source)."""
    from sutra_app.engine import j2, j2_types
    fns = [j2.J2Run._pick_template, j2.J2Run._tools_template, j2.J2Run._record_no_template, j2.J2Run._route_template,
           j2.J2Run._template_need, j2_types.template_artifact, j2_types.template_path]
    return [(f.__qualname__, textwrap.dedent(inspect.getsource(f))) for f in fns]


def _literals(source):
    """Every string literal of a function but its docstring (f-string parts included)."""
    fn = ast.parse(source).body[0]
    body = fn.body[1:] if fn.body and isinstance(fn.body[0], ast.Expr) and isinstance(getattr(fn.body[0], "value", None), ast.Constant) else fn.body
    return [n.value for stmt in body for n in ast.walk(stmt) if isinstance(n, ast.Constant) and isinstance(n.value, str)]


def _preset_names():
    """The library's preset names (templates/<name>/generic.json) but the goal generic: the names a run must never be mapped to."""
    from sutra_app.engine import j2_types
    return set(j2_types.templated()) - {j2_types.GOAL}


def test_the_template_picking_code_spells_no_preset_name():
    import re
    names = _preset_names()
    assert "website" in names
    word = re.compile(r"\b(" + "|".join(sorted(map(re.escape, names))) + r")\b")
    for label, src in _picking_code():
        hits = [s for s in _literals(src) if word.search(s)]
        assert not hits, f"{label} spells a preset name in {hits}: no name is mapped to a template"


def test_the_hard_coding_check_can_fail():
    import re
    word = re.compile(r"\b(" + "|".join(sorted(map(re.escape, _preset_names()))) + r")\b")
    src = 'def f(self):\n    """website in a docstring is fine"""\n    return self.output if self.doc else "website"\n'
    assert [s for s in _literals(src) if word.search(s)] == ["website"]


def test_the_picking_code_reads_no_environment_but_the_library_switches():
    for label, src in _picking_code():
        assert "os.environ" not in src and "getenv" not in src, label
    assert os.path.isfile(Path(__file__).resolve().parents[2] / "sutra_app" / "engine" / "templates" / "goal" / "generic.json")
