"""D572 (P98), amended by D729 (P226): a new page type is complete, an incomplete one is refused, a broken saved one is mended. `-k d572_ or
d729_` selects all. Made-up data only; no network, no model: the planner is the offline mock.

The bug D572 fixed: Adaptation made a second page type, `web_app`. Its run stopped with "missing conditions, rubric, done, intake,
charter_format", and the artifact screen then failed with `KeyError: 'workflow'`. The `page` form of `types.json` carried none of those
parts (only `website` did), `create` never loaded what it made, and `load` took an empty object for a part. D572 copied website's parts
into the new type.

D729 (hard-coding audit row 1): that copy gave every game or web app website's rules (a nav to every section, a hero, forms, tel: and
wa.me links, a 7-item design rubric). Sutra is the harness: the page form now has its own parts (workflow, cost, done, intake, charter
format), and a new page type carries the rubric the model wrote and the checks it picked from the form's offered list. Only a type saved
before D729, which has neither, is still mended from website, and only its conditions and rubric."""
import json
import re
from pathlib import Path

import pytest
from test_engine_patches import fresh_j2, mock_mode  # noqa: F401  (mock_mode is an autouse fixture)
from test_plan_runs_documents import choose, planned_docs, texts

FORM_PARTS = ("workflow", "cost", "done", "intake", "charter_format")      # D729: the page form's own
MENDED = ("conditions", "rubric")      # what a page type saved before D729 still takes from website
RULES = {"rubric": ["It does the job its charter names", "Its controls answer at once"], "checks": ["N1", "N2"]}
NOTE = "The type web_app was missing parts; they were filled in from website."
NOTHING_TO_COPY = ("it lacks conditions, rubric, and no type of the page form in types.json has them all, so there is nothing to fill "
                   "them in from")


@pytest.fixture
def j2local(tmp_path):
    """J2 with a local type store of its own (`tmp_path/types`), so a test may save a type without touching another test's."""
    with fresh_j2(tmp_path / "env", J2_TYPES_DIR=tmp_path / "types") as mod:
        yield mod


@pytest.fixture(autouse=True)
def types_json_is_never_written(j2local):
    """Every test here: `artifacts/types.json` is the shipped data, byte for byte the same afterwards."""
    path = Path(j2local.j2_types.TYPES_PATH)
    before = path.read_bytes()
    yield
    assert path.read_bytes() == before


@pytest.fixture
def make_run(j2local, tmp_path):
    n = [0]

    def make(**kw):
        n[0] += 1
        return j2local.J2Run(run_dir=tmp_path / "runs" / f"j2-20261207-1200{n[0]:02d}-7f3a", **kw)
    return make


def broken(name="web_app", form="page", **kw):
    """A local type as `create` saved it before D572: the planner's fields, no part of its own."""
    label = name.replace("_", " ").capitalize()
    return {"name": name, "kind": "type", "label": label, "tag": label, "color": "--other", "form": form, "deliverable": True,
            "triggers": [], "groups": [], "depends_on": [], "made_by": "adaptation", **kw}


def save_store(t, *entries):
    """types.local.json written here, not with `_write_local`, so a change to that writer cannot hide in the fixture."""
    path = Path(t.LOCAL_TYPES_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('{\n  "types": [\n' + ",\n".join("    " + json.dumps(e) for e in entries) + "\n  ]\n}\n", encoding="utf-8")
    t._CACHE.clear()
    return path


def website(t):
    return next(e for e in t.entries() if e.get("name") == "website")


def run_folder(tmp_path, *types, files=None):
    """A run folder that built a page of each of these types: deliverables.json names them, site/index.html is the page."""
    run = tmp_path / "a-run"
    (run / "site").mkdir(parents=True)
    (run / "site" / "index.html").write_text("<!doctype html><html><body><h1>Hi</h1></body></html>", encoding="utf-8")
    (run / "deliverables.json").write_text(json.dumps({"deliverables": list(types)}), encoding="utf-8")
    for name, text in (files or {}).items():
        (run / name).write_text(text, encoding="utf-8")
    return str(run)


def saved_rows(type_, form, file):
    """artifacts.json as a finished run saved it, with one row: the deliverable of a type the store may no longer have."""
    row = {"name": type_.replace("_", " ").capitalize(), "type": type_, "kind": "type", "form": form, "file": file, "deliverable": True,
           "workflows": [], "depends_on": [], "version": 1, "sha256": "0" * 64, "time": "2026-12-07T12:00:00"}
    return json.dumps({"schema": "artifacts/1", "rows": [row]})


def types_without_website(t, tmp_path):
    """A copy of types.json with no website: the page form is left with no complete type to copy from."""
    data = json.loads(Path(t.TYPES_PATH).read_text(encoding="utf-8"))
    data["types"] = [e for e in data["types"] if e.get("name") != "website"]
    path = tmp_path / "types-no-website.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return str(path)


def saved(t):
    return json.loads(Path(t.LOCAL_TYPES_PATH).read_text(encoding="utf-8"))["types"]


# ---------------------------------------------------------------------------------------------- a new type is complete
def test_d729_a_new_page_type_has_its_forms_parts_and_the_models_rules(j2local):
    t = j2local.j2_types
    made = t.create("web_app", "Web app", None, form="page", rules=RULES)
    assert made["rubric"] == [{"id": "Q-1", "text": RULES["rubric"][0]}, {"id": "Q-2", "text": RULES["rubric"][1]}]
    assert made["conditions"] == {"file": "website.json", "ids": ["N1", "N2"]}
    assert not [k for k in FORM_PARTS if k in made]      # nothing copied: the form gives them
    got, form = t.load("web_app"), t.forms()["page"]
    assert (got["label"], got["noun"], got["entry_file"]) == ("Web app", "Web app", "site/index.html")
    assert got["rubric"][:2] == (("Q-1", RULES["rubric"][0]), ("Q-2", RULES["rubric"][1])) and got["done"] == form["done"].replace("{label}", "Web app")
    assert got["rubric"][2:] == ((t.QUALITY_ID, t.QUALITY_ITEM),)      # D754: and the quality item after them
    assert [i for i, _ in t.load("website")["rubric"]] == [f"R-{n}" for n in range(1, 8)] + ["U-1"]      # website keeps its own
    assert [x["name"] for x in saved(t)] == ["web_app"] and t.take_repairs() == [] and t.refused() == []


def test_d572_a_new_type_of_a_form_that_gives_the_parts_copies_nothing(j2local):
    t = j2local.j2_types
    made = t.create("field_guide", "Field guide", None, form="agent")
    assert not [k for k in FORM_PARTS + MENDED if k in made]
    assert t.load("field_guide")["output"] == "folder"


def test_d729_a_new_page_type_needs_no_website_and_is_asked_for_its_rules(j2local, tmp_path):
    t = j2local.j2_types
    other = types_without_website(t, tmp_path)
    assert t.create_problems("web_app", "Web app", None, None, path=other, form="page", rules=RULES) == []      # nothing to copy
    assert t.create_problems("web_app", "Web app", None, None, form="page") == [
        "it needs its rubric: 1 to 9 qualities, each a sentence, that a reviewer judges this type on, for what it is",
        "it needs its checks: the ids of the checks it must pass, from N1, N2, N3, N4, N5, N6, N7, N8, N9 ([] when none applies)"]
    assert t.create_problems("web_app", "Web app", None, None, form="page", rules={**RULES, "checks": ["N99"]})[0].startswith(
        "it needs its checks")
    with pytest.raises(ValueError, match="new type web_app: it needs its rubric"):
        t.create("web_app", "Web app", None, form="page")
    assert not Path(t.LOCAL_TYPES_PATH).exists()


def test_d572_the_finished_type_is_loaded_before_it_is_written(j2local, tmp_path, monkeypatch):
    t = j2local.j2_types
    roles = tmp_path / "no-roles"
    roles.mkdir()
    monkeypatch.setattr(t, "AGENTS_DIR", str(roles))      # a page's builder is a role file: it is not there
    assert t.create_problems("web_app", "Web app", None, None, form="page", rules=RULES) == ["file not found for builder"]
    with pytest.raises(ValueError) as e:
        t.create("web_app", "Web app", None, form="page", rules=RULES)
    assert str(e.value) == "new type web_app: file not found for builder"
    assert not Path(t.LOCAL_TYPES_PATH).exists() and "web_app" not in t.names()
    monkeypatch.undo()
    assert t.create_problems("web_app", "Web app", None, None, form="page", rules=RULES) == []


def test_d572_every_refusal_it_had_it_keeps(j2local):
    t = j2local.j2_types
    assert t.create_problems("web_app", "Web app", None, None, form=None) == ["it needs its form: one of FORMS (page, document, agent, notes)"]
    assert t.create_problems("web_app", "Web app", None, None, form="nonesuch") == [
        "form 'nonesuch' is not one of page, document, agent, notes"]
    assert t.create_problems("Web App", "Web app", None, None, form="page", rules=RULES) == [
        "name 'Web App' must be lower case letters, digits and _ (2 to 41 characters)"]
    assert t.create_problems("website", "Site", None, None, form="page", rules=RULES) == ["type website already exists"]
    assert t.create_problems("web_app", " ", None, None, form="page", rules=RULES) == ["it needs a label"]
    assert t.create_problems("web_app", "Web app", None, None, practice="yes", form="page", rules=RULES) == [
        "recommended_practice 'yes' must be true or false"]
    assert t.create_problems("a_doc", "A doc", ["A"], "a_doc.md", form="document") == [
        "form 'document' is not offered: a written document is a file a workflow writes inside the product"]


# ---------------------------------------------------------------------------------------------- load takes an empty object for none
@pytest.mark.parametrize("part,value,reason", [
    ("workflow", lambda m: {}, "workflow"),
    ("cost", lambda m: {}, "cost"),
    ("done", lambda m: {}, "done"),
    ("intake", lambda m: {}, "intake"),
    ("file", lambda m: None, "file"),
    ("cost", lambda m: {k: v for k, v in m["cost"].items() if k != "card"}, "cost.card"),
    ("cost", lambda m: {**m["cost"], "card": ""}, "cost.card"),
    ("cost", lambda m: {k: v for k, v in m["cost"].items() if k != "parts"}, "cost.parts"),
    ("cost", lambda m: {**m["cost"], "parts": {"styling": "1"}}, "cost.parts"),
    ("cost", lambda m: {**m["cost"], "item_parts": [{"about": "no part"}]}, "cost.item_parts"),
    ("workflow", lambda m: {"refs": m["workflow"]["refs"]}, "workflow.template"),
    ("workflow", lambda m: {"template": m["workflow"]["template"]}, "workflow.refs"),
    ("workflow", lambda m: {**m["workflow"], "refs": "("}, "workflow.refs"),
])
def test_d572_load_refuses_an_empty_or_unreadable_part(j2local, monkeypatch, part, value, reason):
    t = j2local.j2_types
    real = t._merged
    monkeypatch.setattr(t, "_merged", lambda name, path=None, entry=None: (lambda m: {**m, part: value(m)})(real(name, path, entry)))
    with pytest.raises(ValueError) as e:
        t.load("website")
    assert str(e.value) == f"website: missing {reason}"


def test_d572_load_keeps_a_rubric_item_check_and_loads_website_as_before(j2local, monkeypatch):
    t = j2local.j2_types
    assert t.load("website")["rates"] == "rates"
    real = t._merged
    monkeypatch.setattr(t, "_merged", lambda name, path=None, entry=None: {**real(name, path, entry), "rubric": [{}]})
    with pytest.raises(ValueError, match="website: every rubric item needs an id and a text"):
        t.load("website")


# ---------------------------------------------------------------------------------------------- a broken saved type is mended
def test_d572_a_broken_saved_type_is_mended_once(j2local, monkeypatch):
    t = j2local.j2_types
    path = save_store(t, broken())
    writes, real = [], t._write_local
    monkeypatch.setattr(t, "_write_local", lambda types: (writes.append([x["name"] for x in types]), real(types))[1])
    before = path.read_bytes()
    site = website(t)
    mended = next(e for e in t.entries() if e["name"] == "web_app")      # the first read
    assert all(mended[k] == site[k] for k in MENDED) and mended["local"] is True
    assert path.read_bytes() != before and writes == [["web_app"]]
    assert len(saved(t)) == 1 and all(saved(t)[0][k] == site[k] for k in MENDED)
    assert t.take_repairs() == [{"text": NOTE, "event": "web_app: " + ", ".join(MENDED) + " filled in from website"}]
    after, stamp = path.read_bytes(), path.stat().st_mtime_ns
    t._CACHE.clear()      # a second read, as another process would make it: nothing is cached
    assert next(e for e in t.entries() if e["name"] == "web_app")["rubric"] == site["rubric"]
    assert writes == [["web_app"]] and path.read_bytes() == after and path.stat().st_mtime_ns == stamp
    assert t.take_repairs() == []      # said once
    assert t.load("web_app")["label"] == "Web app" and t.refused() == []      # and the run that crashed on it can load it


def test_d572_a_part_that_is_only_partly_there_keeps_what_is_sound(j2local):
    t = j2local.j2_types
    save_store(t, broken(cost={"card": "own-card"}, workflow={"template": "own-template"}, done="Done: it is."))
    got = next(e for e in t.entries() if e["name"] == "web_app")
    form = t.forms()["page"]
    assert got["cost"] == {"card": "own-card"} and got["workflow"] == {"template": "own-template"}      # D729: the form gives the rest
    assert got["done"] == "Done: it is."      # a whole part is never replaced
    assert [r["event"] for r in t.take_repairs()] == ["web_app: conditions, rubric filled in from website"]
    assert t.load("web_app")["rates"] == "own-card" and t._merged("web_app")["workflow"]["refs"] == form["workflow"]["refs"]


def test_d572_the_artifact_screen_answers_for_a_mended_type(j2local, tmp_path):
    t, A = j2local.j2_types, j2local.j2_artifacts
    save_store(t, broken())
    run = run_folder(tmp_path, "web_app")
    shown = A.listing(run)      # what the Artifacts tab (views.artifacts) answers: it raised KeyError: 'workflow'
    assert [(r["type"], r["file"], r["label"], r["form"]) for r in shown["deliverables"]] == [("web_app", "site/index.html", "Web app", "page")]
    assert next(x for x in A.load_types(run)["types"] if x["name"] == "web_app")["workflow"] == website(t)["workflow"]
    assert [n["id"] for n in j2local.j2_map.build(run)["nodes"] if n["id"] == "work:web_app"] == ["work:web_app"]      # the Map reads it too
    assert A.groups(run)["groups"]


def test_d572_a_whole_store_is_not_touched(j2local, monkeypatch):
    t = j2local.j2_types
    t.create("web_app", "Web app", None, form="page", rules=RULES)
    t.create("field_guide", "Field guide", None, form="agent")
    path = Path(t.LOCAL_TYPES_PATH)
    stamp, data = path.stat().st_mtime_ns, path.read_bytes()
    (path.parent / ".lock").unlink()
    t._CACHE.clear()
    monkeypatch.setattr(t, "_write_local", lambda types: pytest.fail("a store whose types are whole is never rewritten"))
    assert {"web_app", "field_guide"} <= set(t.names())
    assert path.stat().st_mtime_ns == stamp and path.read_bytes() == data
    assert not (path.parent / ".lock").exists() and t.take_repairs() == []      # nor is its lock even taken


def test_d572_a_type_whose_form_is_unknown_is_refused_not_repaired(j2local):
    t = j2local.j2_types
    odd = broken("odd_app", form="nonesuch")
    path = save_store(t, broken(), odd)
    before = path.read_bytes()
    assert "odd_app" not in t.names() and "web_app" in t.names()
    assert t.refused() == ["local type odd_app refused: its form 'nonesuch' is not one of the forms of types.json "
                           "(page, document, agent, notes), so nothing can be filled in for it"]
    assert saved(t)[1] == odd and "rubric" not in saved(t)[1]      # left as it is: never repaired, never dropped from the file
    assert "rubric" in saved(t)[0]      # the one beside it was mended
    assert path.read_bytes() != before and [r["event"].split(":")[0] for r in t.take_repairs()] == ["web_app"]


def test_d572_a_type_with_nothing_to_copy_from_is_refused_and_left_as_it_is(j2local, tmp_path):
    t = j2local.j2_types
    t.create("made_page", "Made page", None, form="page", rules=RULES)      # whole, but a type of the store: never one to copy from
    path = save_store(t, *saved(t), broken())
    before, other = path.read_bytes(), types_without_website(t, tmp_path)
    assert "web_app" not in t.names(other) and "made_page" in t.names(other)
    assert t.refused(other) == [f"local type web_app refused: {NOTHING_TO_COPY}"]
    assert path.read_bytes() == before and t.take_repairs() == []


def test_d572_a_busy_store_serves_the_mended_type_unsaved(j2local, monkeypatch):
    from sutra_app import oslayer
    t = j2local.j2_types
    path = save_store(t, broken())
    before = path.read_bytes()
    monkeypatch.setattr(t, "REPAIR_LOCK_WAIT_S", 0.1)
    import os
    fd = os.open(str(path.parent / ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    assert oslayer.try_lock(fd)      # another run holds the store
    try:
        assert next(e for e in t.entries() if e["name"] == "web_app")["rubric"] == website(t)["rubric"]      # used, mended, at once
        assert path.read_bytes() == before      # but not saved
        t._CACHE.clear()
        t.entries()
        assert [n["event"].split(":")[0] for n in t.take_repairs()] == ["web_app"]      # and said once, not once per read
    finally:
        oslayer.unlock(fd)
        os.close(fd)
    t._CACHE.clear()
    t.entries()      # the store is free: this read saves it
    assert path.read_bytes() != before and "rubric" in saved(t)[0]


def test_d572_a_store_another_process_mended_meanwhile_is_not_written_again(j2local, monkeypatch):
    t = j2local.j2_types
    site = website(t)      # read first: reading the store below would mend it
    save_store(t, broken())
    done = [{**broken(), **{k: site[k] for k in MENDED}}]      # what the other process saved while this one waited for the lock
    seen = []
    real = t._read_local
    monkeypatch.setattr(t, "_read_local", lambda: real() if not seen.append(1) and len(seen) == 1 else done)
    monkeypatch.setattr(t, "_write_local", lambda types: pytest.fail("its work is done: nothing to write"))
    t._CACHE.clear()
    assert next(e for e in t.entries() if e["name"] == "web_app")["rubric"] == site["rubric"]
    assert t.take_repairs() == []      # and it is not this process that says it


def test_d572_a_type_made_beside_a_broken_one_is_made_and_the_broken_one_is_mended_after(j2local, monkeypatch):
    t = j2local.j2_types
    save_store(t, broken())
    monkeypatch.setattr(t, "REPAIR_LOCK_WAIT_S", 0.05)      # `create` holds the lock while it reads: the mend inside it must not wait long
    t.create("field_guide", "Field guide", None, form="agent")
    t._CACHE.clear()
    assert {"web_app", "field_guide"} <= set(t.names())
    assert all("rubric" in e for e in saved(t) if e["name"] == "web_app")


# ---------------------------------------------------------------------------------------------- the run that meets it
def test_d572_the_run_that_meets_a_mended_type_says_so_once(j2local, make_run, monkeypatch):
    save_store(j2local.j2_types, broken())
    first = planned_docs(j2local, make_run, monkeypatch, ["website"])
    choose(first)
    assert texts(first).count(NOTE) == 1
    assert [e["detail"] for e in first.events if e["type"] == "type_repaired"] == ["web_app: " + ", ".join(MENDED) + " filled in from website"]
    assert [e["agent"] for e in first.events if e["type"] == "type_repaired"] == ["adaptation"]
    second = planned_docs(j2local, make_run, monkeypatch, ["website"])
    choose(second)
    assert NOTE not in texts(second) and not [e for e in second.events if e["type"] == "type_repaired"]


def test_d729_a_new_page_type_the_planner_names_is_made_with_its_rules_and_the_run_goes_on(j2local, make_run, monkeypatch):
    t = j2local.j2_types
    run = planned_docs(j2local, make_run, monkeypatch, [{"type": "web_app", "new": {"label": "Web app", "form": "page", **RULES}}])
    assert choose(run) is True
    assert run.output == "web_app" and run.out["label"] == "Web app"      # output_def loaded it: no "missing conditions, ..."
    assert [i for i, _ in run.out["rubric"]] == ["Q-1", "Q-2", "U-1"]      # D754: the quality item last
    assert [e["detail"] for e in run.events if e["type"] == "new_type"] == ["web_app: "]
    assert not [e for e in run.events if e["type"] in ("new_type_refused", "type_repaired")]
    assert saved(t)[0]["conditions"] == {"file": "website.json", "ids": ["N1", "N2"]}


def test_d572_a_new_type_that_cannot_load_is_refused_and_the_run_goes_on_without_it(j2local, make_run, monkeypatch):
    t = j2local.j2_types
    real = t._check

    def check(name, entry):
        if name == "web_app":      # what `load` says of an entry that cannot load (website must still load: the run goes on with it)
            raise ValueError("web_app: missing conditions")
        return real(name, entry)
    monkeypatch.setattr(t, "_check", check)
    run = planned_docs(j2local, make_run, monkeypatch, ["website", {"type": "web_app", "new": {"label": "Web app", "form": "page", **RULES}}])
    choose(run)
    refused = [e for e in run.events if e["type"] == "new_type_refused"]
    assert [e["detail"] for e in refused] == ["new type web_app: missing conditions"]
    assert run.output == "website" and "web_app" not in t.names() and not Path(t.LOCAL_TYPES_PATH).exists()


# ---------------------------------------------------------------------------------------------- no screen reads a type without a workflow
def test_d572_a_page_type_the_store_no_longer_has_opens_with_a_workflow(j2local, tmp_path):
    t, A = j2local.j2_types, j2local.j2_artifacts
    run = run_folder(tmp_path, "gone_page", files={"artifacts.json": saved_rows("gone_page", "page", "site/index.html")})
    assert "gone_page" not in t.names()
    assert "workflow" not in t.recorded(run)["gone_page"]      # D729: the page form gives it
    assert next(x for x in A.load_types(run)["types"] if x["name"] == "gone_page")["workflow"]["refs"] == t.forms()["page"]["workflow"]["refs"]
    assert [r["type"] for r in A.rows(run) if r["type"] == "gone_page"] == ["gone_page"]      # rows() reads workflow.refs: it raised KeyError
    assert [r["type"] for r in A.listing(run)["deliverables"]] == ["gone_page"]


def test_d572_a_recorded_type_of_a_form_with_its_own_workflow_keeps_it(j2local, tmp_path):
    t = j2local.j2_types
    run = run_folder(tmp_path, files={"artifacts.json": saved_rows("gone_notes", "notes", "gone_notes/a.md")})
    assert "workflow" not in t.recorded(run)["gone_notes"]      # load_types gives it its form's, with its own name in it
    assert next(x for x in j2local.j2_artifacts.load_types(run)["types"] if x["name"] == "gone_notes")["workflow"]["refs"] == "^gone_notes/"


def test_d572_every_type_a_screen_reads_has_a_workflow_it_can_use(j2local, tmp_path):
    """The contract the screens rely on (j2_artifacts.rows reads workflow.refs, j2_map workflow.template), over every source of a type:
    the shipped ones, a made one, a mended one, a host one, a recorded one."""
    from sutra_app.engine import capabilities
    t, A = j2local.j2_types, j2local.j2_artifacts
    t.create("made_page", "Made page", None, form="page", rules=RULES)
    capabilities.register(j2local)
    assert any(e.get("host") for e in t.entries())
    save_store(t, broken("old_page"), *saved(t))
    run = run_folder(tmp_path, files={"artifacts.json": saved_rows("gone_page", "page", "site/index.html")})
    shown = [x for x in A.load_types(run)["types"] if x.get("kind") == "type"]
    assert {"website", "made_page", "old_page", "gone_page", "project"} <= {x["name"] for x in shown}
    for x in shown:
        assert isinstance(x["workflow"]["template"], str) and x["workflow"]["template"], x["name"]
        assert re.compile(x["workflow"]["refs"]), x["name"]


# ---------------------------------------------------------------------------------------------- the shipped data stays as it is
def test_d572_none_of_it_writes_types_json(j2local, tmp_path):
    t, A = j2local.j2_types, j2local.j2_artifacts
    path = Path(t.TYPES_PATH)
    before = path.read_bytes()
    t.create("web_app", "Web app", None, form="page", rules=RULES)
    save_store(t, broken("old_page"), broken("odd_app", form="nonesuch"))
    t.entries()
    t.take_repairs()
    A.listing(run_folder(tmp_path, "old_page"))
    assert path.read_bytes() == before
    assert not list(path.parent.glob("*.tmp")) and not list(Path(t.LOCAL_TYPES_PATH).parent.glob("*.tmp"))
