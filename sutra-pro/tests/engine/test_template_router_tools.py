"""P144 (D624): the template router runs on the tools path too, and a workflow's template comes from the type registry only.

1. `j2_types.template_artifact`: the type's own template; else, with builder tools, the goal generic (P270, D782: no form maps a type to a
   template); else none, with the reason.
2. A tools-path run (mock, builder tools on) with the template library: the router runs once per workflow, the builder's task carries the
   YOUR TEMPLATE block, templates.json records each decision, and the library reads the file.
3. A type with no template: no block, no decision, one `no_template` row per workflow with the reason, on the tools path and on the reply path.
4. No hard-coding: the template-picking code spells no output type name, and types.json maps no type to another's template (P270).

The runs go in child processes (J2 reads its environment when it is imported), as the prompt goldens do; this file is the child too.
"""
import ast
import copy
import inspect
import json
import os
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
NO_TEMPLATE_WHY = "test: the registry names no template for this type"
GOAL_WHY = "test: the output type has no template of its own"


# ---- 1. the registry decides ------------------------------------------------------------------------------------------------
def _registry(tmp_path, form_template=None, keep_own=False, name="shop", shipped_form=False):
    """A copy of types.json with one more page type, `name`, that has no template file of its own (unless `keep_own`: then it
    points at website's file). The page form keeps what the shipped file gives it when `shipped_form`; else it names no template
    (P145's "section_template" removed) but `form_template` as its "template" (None: nothing)."""
    from sutra_app.engine import j2_types
    d = json.loads(Path(j2_types.TYPES_PATH).read_text(encoding="utf-8"))
    site = next(t for t in d["types"] if t.get("kind") == "type" and t.get("form") == "page")
    shop = copy.deepcopy(site)
    shop["name"] = name
    shop.pop("template", None)
    if keep_own:
        shop["template"] = f"templates/{site['name']}/generic.json"
    d["types"].insert(d["types"].index(site) + 1, shop)
    if not shipped_form:
        d["forms"]["page"].pop("section_template", None)
    if form_template is not None:
        d["forms"]["page"]["template"] = form_template
    p = tmp_path / "types.json"
    p.write_text(json.dumps(d), encoding="utf-8")
    return str(p), site["name"]


def test_a_type_with_its_own_template_uses_it(tmp_path):
    from sutra_app.engine import j2_types
    path, site = _registry(tmp_path)
    art, why = j2_types.template_artifact(site, path)
    assert art == site and "its own template" in why


def test_a_type_without_a_template_gets_the_goal_template_on_the_tools_path(tmp_path):
    """P270 (D782): no type borrows another type's template through the registry; with builder tools it takes the goal generic."""
    from sutra_app.engine import j2_types
    path, _ = _registry(tmp_path)
    art, why = j2_types.template_artifact("shop", path, goal=True)
    assert art == j2_types.GOAL, why
    assert why == "shop has no template file; its template comes from the library or from the workflow's goal"


def test_a_type_without_a_template_gets_none_on_the_reply_path(tmp_path):
    """P270 (D782): a builder without tools replies in the output's own format, which a goal template is not: it keeps its plain reply."""
    from sutra_app.engine import j2_types
    path, _ = _registry(tmp_path)
    art, why = j2_types.template_artifact("shop", path)
    assert art is None
    assert why == "shop has no template file; a builder without tools keeps its plain reply (a goal template needs builder tools)"


@pytest.mark.parametrize("key", ["template", "section_template"])
def test_a_form_that_names_a_template_maps_no_type_to_it(tmp_path, key):
    """P270 (D782): what a form names in types.json (P145's "section_template", or a fixed "template") is never read to pick a template."""
    from sutra_app.engine import j2_types
    path, site = _registry(tmp_path)
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    d["forms"]["page"][key] = f"templates/{site}/generic.json"
    Path(path).write_text(json.dumps(d), encoding="utf-8")
    assert j2_types.template_artifact("shop", path, goal=True)[0] == j2_types.GOAL
    assert j2_types.template_artifact("shop", path)[0] is None


def test_web_app_gets_the_goal_template_not_the_page_forms(tmp_path):
    """P270 (D782) replaces P145: a run's web_app (a page type without a template of its own) no longer fills website's section
    template through the page form; it routes through the library from the goal generic, and the page form stays offered."""
    from sutra_app.engine import j2_types
    path, site = _registry(tmp_path, name="web_app", shipped_form=True)
    assert j2_types.template_artifact("web_app", path, goal=True)[0] == j2_types.GOAL
    assert j2_types.template_artifact(site, path, goal=True)[0] == site       # a type with its own template keeps it
    assert not j2_types.templated_form("page", path)


def test_no_goal_template_file_gives_none_with_the_reason(tmp_path, monkeypatch):
    from sutra_app.engine import j2_types
    path, _ = _registry(tmp_path)
    real = j2_types.template_path
    monkeypatch.setattr(j2_types, "template_path", lambda n, p=None: str(tmp_path / "missing.json") if n == j2_types.GOAL else real(n, p))
    art, why = j2_types.template_artifact("shop", path, goal=True)
    assert art is None and "there is no goal template" in why


def test_an_unknown_output_gets_none():
    from sutra_app.engine import j2_types
    assert j2_types.template_artifact("no_such_type_p144") == (None, "no_such_type_p144 is not a type of the registry")
    assert j2_types.template_artifact("no_such_type_p144", goal=True)[0] is None


def test_the_shipped_registry_today():
    """What the shipped types.json resolves to (P270, D782): a type with its own template uses it; every other type takes the goal
    generic with builder tools and none without; the goal generic is a template file and no output type is named like it."""
    from sutra_app.engine import j2_types
    assert os.path.isfile(j2_types.template_path(j2_types.GOAL)) and j2_types.GOAL not in j2_types.names()
    for n in j2_types.names():
        own = os.path.isfile(j2_types.template_path(n))
        assert j2_types.template_artifact(n, goal=True)[0] == (n if own else j2_types.GOAL), n
        assert j2_types.template_artifact(n)[0] == (n if own else None), n


# ---- 2 and 3. runs ------------------------------------------------------------------------------------------------------------
def _child(work, mode):
    """Run the boutique brief in mock mode; `mode` is a set of words: tools (builder tools on), none (the registry gives no template)."""
    sys.path.insert(0, str(REPO / "scripts"))
    import record_engine_golden as rec
    env = {**rec.COMMON_ENV, "J2_FIXES": "0", "J2_TEMPLATE_LIBRARY": "1", "J2_RUNS_DIR": os.path.join(work, "runs"),
           "J2_LIBRARY_DIR": os.path.join(work, "library"), "J2_MEMORY_FILE": os.path.join(work, "lessons.jsonl"),
           "J2_PLAYBOOK_FILE": os.path.join(work, "playbooks.jsonl"), **rec.PINNED_ENV}
    if "tools" in mode:
        env["J2_AGENT_TOOLS"] = "1"
    os.environ.update(env)
    from sutra_app.engine import j2, j2_check, j2_types
    j2_check.find_chrome = lambda: None
    if "none" in mode:
        j2_types.template_artifact = lambda name, path=None, goal=False: (None, NO_TEMPLATE_WHY)
    if "goal" in mode:      # P270 (D782): the output type has no template of its own, as a program or a local page type
        j2_types.template_artifact = lambda name, path=None, goal=False: (j2_types.GOAL, GOAL_WHY) if goal else (None, NO_TEMPLATE_WHY)
    run = j2.J2Run()
    run.budget = 1400

    def say(text):
        assert run.user_says(text)
        end = time.time() + 280
        while run.status != "waiting":
            assert time.time() < end, "the run did not stop"
            time.sleep(0.01)
    say(rec.BOUTIQUE_BRIEF)
    for _ in range(6):
        if not run.paused:
            break
        say("Option 2" if run.paused["kind"] == "conflict" else "1")
    print(json.dumps({"dir": run.dir, "general": run._general(), "builders": sorted({w["id"] for w in run._all_wfs()})}))


def _run(tmp_path, *mode):
    work = tmp_path / "work"
    work.mkdir()
    env = {k: v for k, v in os.environ.items() if not k.startswith(("J2_", "STUDIO_", "SUTRA_"))}
    env["PYTHONPATH"] = str(REPO)
    res = subprocess.run([sys.executable, __file__, str(work), *mode], capture_output=True, text=True, env=env, cwd=work, timeout=600)
    assert res.returncode == 0, res.stderr[-3000:]
    out = json.loads(res.stdout.strip().splitlines()[-1])
    d = Path(out["dir"])
    calls = [json.loads(x) for x in (d / "calls.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    tpl = json.loads((d / "templates.json").read_text(encoding="utf-8")) if (d / "templates.json").is_file() else None
    return out, calls, tpl


def _library_reads(tpl):
    from sutra_app.library.templates import TemplatesFile
    return TemplatesFile.model_validate(tpl)


@pytest.fixture(scope="module")
def tools_run(tmp_path_factory):
    return _run(tmp_path_factory.mktemp("tools"), "tools")


def test_tools_path_routes_a_template_for_every_builder(tools_run):
    out, calls, tpl = tools_run
    assert out["general"] is True
    builders = [c for c in calls if c["fn"].startswith("W-")]
    assert builders and all("\nYOUR TEMPLATE: " in c["prompt"] for c in builders)
    routed = {d["workflow"] for d in tpl["decisions"]}
    assert routed == {c["fn"] for c in builders}
    assert all(d["action"] in ("reused", "extended", "created", "generic") and d["template"] and d["version"] for d in tpl["decisions"])
    assert "no_template" not in tpl
    _library_reads(tpl)


def test_tools_path_block_names_the_routed_template_and_its_fields(tools_run):
    _, calls, tpl = tools_run
    by = {d["workflow"]: d for d in tpl["decisions"]}
    for c in (c for c in calls if c["fn"].startswith("W-")):
        d = by[c["fn"]]
        block = c["prompt"].split("\nYOUR TEMPLATE: ", 1)[1]
        assert block.startswith(f"{d['template']} v{d['version']} ({d['action']}), for {d['section']}. Build the section the html field "
                                "describes; the other fields say what it must contain. You write files, not a JSON reply.\nFIELDS")
        assert "\nFIELDS (* = required):\n- id* (string): " in block
        assert "\nRULES:\n- the html has no <html>, <head> or <body> tags" in block       # the generic's rules come first, for a specialised one too


def test_tools_path_records_no_style_guide_row(tools_run):
    _, _, tpl = tools_run
    assert all(d["section"] != "Style guide" for d in tpl["decisions"])


def test_tools_path_type_without_template_gets_none_recorded(tmp_path):
    out, calls, tpl = _run(tmp_path, "tools", "none")
    builders = [c for c in calls if c["fn"].startswith("W-")]
    assert builders and not any("YOUR TEMPLATE" in c["prompt"] for c in builders)
    assert tpl["decisions"] == []
    rows = tpl["no_template"]
    assert {r["workflow"] for r in rows} == {c["fn"] for c in builders}
    assert all(r["action"] == "none" and r["reason"] == NO_TEMPLATE_WHY and r["output"] for r in rows)
    _library_reads(tpl)


def test_reply_path_type_without_template_gets_none_recorded(tmp_path):
    out, calls, tpl = _run(tmp_path, "none")
    assert out["general"] is False
    assert tpl["decisions"] == []
    assert tpl["no_template"] and all(r["action"] == "none" and r["reason"] == NO_TEMPLATE_WHY for r in tpl["no_template"])
    assert not any("YOUR TEMPLATE" in c["prompt"] for c in calls)
    _library_reads(tpl)


def test_tools_path_type_without_its_own_template_routes_a_goal_template(tmp_path):
    """P270 (D782), P273 (D785): end to end, mock, builder tools on: every builder of an output with no template of its own gets a
    goal template from the router, and its block opens with the goal brief, not the sentence about the html field."""
    from sutra_app.engine import j2_template_lib
    out, calls, tpl = _run(tmp_path, "tools", "goal")
    builders = [c for c in calls if c["fn"].startswith("W-")]
    assert builders and {d["workflow"] for d in tpl["decisions"]} == {c["fn"] for c in builders}
    assert all(d["artifact"] == "goal" and d["section"] == "Work" for d in tpl["decisions"])
    brief = j2_template_lib.settings()["goal"]["brief"]
    for c in builders:
        block = c["prompt"].split("\nYOUR TEMPLATE: ", 1)[1]
        assert f"for Work. {brief} You write files, not a JSON reply.\nFIELDS" in block and "html field" not in block
        assert "\n- purpose* (string): " in block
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
           j2.J2Run._template_need, j2_types.template_artifact, j2_types.template_path, j2_types._template_file_of]
    return [(f.__qualname__, textwrap.dedent(inspect.getsource(f))) for f in fns]


def _literals(source):
    """Every string literal of a function but its docstring (f-string parts included)."""
    fn = ast.parse(source).body[0]
    body = fn.body[1:] if fn.body and isinstance(fn.body[0], ast.Expr) and isinstance(getattr(fn.body[0], "value", None), ast.Constant) else fn.body
    return [n.value for stmt in body for n in ast.walk(stmt) if isinstance(n, ast.Constant) and isinstance(n.value, str)]


def _type_names():
    """Every output type name: the registry's (its data records left out) and the ones the app has met (test_engine_no_type_names)."""
    from sutra_app.engine import j2_types
    import test_engine_no_type_names as nt
    met = set(nt.NAME.pattern.split("(")[1].split(")")[0].split("|")) - {"document"}       # "document" is a form word, not a type
    return {n for n in j2_types.names() if j2_types.info(n)["form"] != "data"} | met


def test_the_template_picking_code_spells_no_output_type_name():
    import re
    names = _type_names()
    assert "website" in names
    word = re.compile(r"\b(" + "|".join(sorted(map(re.escape, names))) + r")\b")
    for label, src in _picking_code():
        hits = [s for s in _literals(src) if word.search(s)]
        assert not hits, f"{label} spells an output type name in {hits}: the template must come from the type registry"


def test_the_hard_coding_check_can_fail():
    import re
    names = _type_names()
    word = re.compile(r"\b(" + "|".join(sorted(map(re.escape, names))) + r")\b")
    src = 'def f(self):\n    """website in a docstring is fine"""\n    return self.output if self.doc else "website"\n'
    assert [s for s in _literals(src) if word.search(s)] == ["website"]



def _registry_mappings(d):
    """P270 (D782): every place a types.json maps a type to a template that is not its own, as readable lines: a form's
    "section_template" (P145), a form's "template" that is a fixed file rather than the {name} pattern of each type's own file, and
    a type whose "template" lies in another type's folder."""
    out = []
    for form, f in (d.get("forms") or {}).items():
        if not isinstance(f, dict):
            continue
        if f.get("section_template"):
            out.append(f"form {form}: section_template {f['section_template']}")
        if f.get("template") and "{name}" not in str(f["template"]):
            out.append(f"form {form}: template {f['template']}")
    for t in d.get("types") or []:
        rel = str(t.get("template") or "")
        if rel and t.get("name") not in Path(rel).parts:
            out.append(f"type {t.get('name')}: template {rel}")
    return out


def test_types_json_maps_no_type_to_a_template():
    from sutra_app.engine import j2_types
    d = json.loads(Path(j2_types.TYPES_PATH).read_text(encoding="utf-8"))
    assert _registry_mappings(d) == []


def test_the_types_json_check_can_fail():
    d = {"forms": {"page": {"section_template": "templates/website/generic.json"}, "doc": {"template": "templates/prd/generic.json"},
                   "document": {"template": "templates/{name}/generic.json"}},
         "types": [{"name": "shop", "template": "templates/website/generic.json"}, {"name": "prd", "template": "library/types/prd/generic.json"}]}
    assert _registry_mappings(d) == ["form page: section_template templates/website/generic.json", "form doc: template templates/prd/generic.json",
                                     "type shop: template templates/website/generic.json"]

if __name__ == "__main__":
    _child(sys.argv[1], set(sys.argv[2:]))
