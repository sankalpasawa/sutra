"""P318 (D882): a template carries the business it was made for, on this computer and in a shared copy; and a required field that names a
file fits when the workflow declares that file. Found when a second computer was offered a shared template, chose to reuse it, and code
refused it ("requires test_file, which this section does not hold") though the workflow declared site/test_page.py.

Every business, fact, name and file below is made up for the test. No network is used."""
import json
import os
from types import SimpleNamespace

import pytest

from sutra_app.engine import j2_template_lib as L
from sutra_app.engine import shared_library, shared_share, wf_templates
from sutra_app.engine.j2 import J2Run
from sutra_app.library.records import RecordRejected, check_record

from test_shared_folder_d881 import desk, settings  # noqa: F401  (`desk` is a fixture)
from test_shared_folder_d881 import _root  # noqa: F401  (its autouse folder)
from test_shared_library import GIT, run_git, world  # noqa: F401  (`world` is a fixture)

SHOP = "Marlow Spoke Works"
OUTPUTS = ["test_site/index.html", "test_site/test_page.py"]
# the W-1 of the second computer, in its own shape: 14 items about one page, none of which names the test file
ITEMS = ["The hero section of the page shows the shop name Marlow Spoke Works.", "The hero section of the page has one line about same-day repairs.",
         "The service list on the page shows the puncture fix priced at £8.", "The opening hours on the page show Tue to Sat, 9 to 6.",
         "The page has a \"how a repair works\" section with exactly three steps in order.", "The page contains no contact form."]
PAGE_FIELDS = ["page_file", "test_file", "shop_name", "same_day_line", "services", "opening_hours", "repair_heading", "repair_steps", "exclusions"]
CITED = {"exclusions": "The page contains no contact form.",      # what Adaptation cited there
         "services": "The service list on the page shows the puncture fix priced at £8."}


@pytest.fixture(autouse=True)
def library(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "data" / "library"))


def _spec(name, fields, site=SHOP, run="test-run-1", types=None, **context):
    gen = [f.model_dump() for f in L.generic("goal", "Work").fields]
    own = [{"name": f, "type": (types or {}).get(f, "string"), "required": True, "description": f"the {f}"} for f in fields]
    return L.SpecialisedTemplate.model_validate({
        "name": name, "description": f"{name} (test)", "artifact": "goal", "section": "Work", "kind": "specialised", "extends": L.generic_ref("goal", "Work"),
        "fields": gen + own, "objects": [], "rules": [], "made_by": {"run": run, "workflow": "W-1", "atom": "W-1.a1", "agent": "test"},
        "context": {"business_type": "not recorded", "facts_used": ITEMS, "fingerprint": "made-up", **({"business": site} if site else {}), **context}})


def _need(outputs=OUTPUTS, facts=ITEMS, site=SHOP, wid="W-1"):
    """The need as a run makes it: J2Run._template_need, from the workflow's own record."""
    run = SimpleNamespace(doc=False, goal={"title": f"{site} one-page website", "business": site, "done_when": facts, "facts": []})
    w = {"id": wid, "name": "Build the page", "purpose": "the page", "covers": list(range(1, len(facts) + 1)), "outputs": outputs, "atoms": [{"id": f"{wid}.a1"}]}
    return J2Run._template_need(run, w, "goal", "Work")


def _route(ref, need, fits=CITED, run="test-run-2"):
    def make(system, user, mock, schema):
        gen = [f.model_dump() for f in L.generic("goal", "Work").fields]
        return json.dumps({"reason": "test", "action": "create", "template": None, "use_when": "a test part",
                           "spec": {"name": "Test own template", "description": "made up", "fields": gen, "objects": [], "rules": []}})
    return L.route(need, {"run": run, "workflow": need["workflow"], "atom": need["atom"], "agent": "test"}, ask=make,
                   choice={"action": "reuse", "template": ref, "reason": "the same one-page site and its page test", "fits": fits})


# ---- 1. the charter keeps the business, and the template carries it ------------------------------------------------------------
def _charter(**more):
    return {"statement": "Deliver a one-page website for Marlow Spoke Works.", "title": "Marlow Spoke Works one-page website", "done_when": ITEMS, **more}


def test_a_charter_with_a_business_is_a_valid_goal_record_and_keeps_it():
    for name in ("goal.json", "goal.v2.json"):
        assert check_record(name, _charter(business=SHOP))[0].model.business == SHOP
    assert check_record("goal.json", _charter(business=""))[0].model.business == "", "a brief that names none"
    assert check_record("goal.json", _charter())[0].model.business == "", "an older charter"
    with pytest.raises(RecordRejected):
        check_record("goal.json", _charter(busines=SHOP))      # the record is still closed to a field nobody declared


def test_a_new_template_carries_the_charters_business_in_its_own_record_and_on_its_row():
    t, rec = _route("none@1", _need())
    assert rec["action"] == "created" and t.context.business == SHOP
    spec, meta, _ = L.load("goal", "work", L.slug(t.name), t.version)
    assert spec["context"]["business"] == SHOP and meta["business"]["name"] == SHOP
    assert L.template_business(L.index()["templates"][0]) == SHOP, "before the run is collected, and without its folder"
    assert [c["business"] for c in wf_templates.cards("goal", "Work", SHOP)] == [SHOP] and wf_templates.cards("goal", "Work", "Test Thread Store") == []


def test_the_business_is_no_part_of_the_sha_so_an_old_template_is_the_same_template():
    assert _spec("Test page", PAGE_FIELDS).compute_sha() == _spec("Test page", PAGE_FIELDS, site=None).compute_sha()
    assert _spec("Test page", PAGE_FIELDS, site=None).context.business == L.NOT_RECORDED


def test_a_stored_version_without_a_business_takes_it_from_the_same_template_and_a_recorded_one_is_never_changed():
    L.store(_spec("Test page", PAGE_FIELDS, site=None))
    assert L.template_business(L.index()["templates"][0]) is None
    assert L.store(_spec("Test page", PAGE_FIELDS))[1:] == (1, False), "the same sha is the same version"
    assert L.template_business(L.index()["templates"][0]) == SHOP and L.load("goal", "work", "test-page", 1)[1]["business"]["name"] == SHOP
    assert L.load("goal", "work", "test-page", 1)[0]["context"]["business"] == L.NOT_RECORDED, "a version's spec is never rewritten"
    L.store(_spec("Test page", PAGE_FIELDS, site="Test Thread Store"))
    assert L.template_business(L.index()["templates"][0]) == SHOP


# ---- the shared copy -----------------------------------------------------------------------------------------------------------
REF = {"artifact": "goal", "section": "work", "slug": "test-page", "version": 1}


def _share(kw, label="run-a"):
    return shared_share.send_many([("template", REF)], label, **kw)


def _shared_spec(shared, branch, n):
    return json.loads(run_git(shared.bare, "show", f"{branch}:shared-library/templates/goal/work/test-page/v{n}/spec.json"))


def _another_computer(tmp_path, shared, monkeypatch):
    other = tmp_path / "other"
    (other / "library").mkdir(parents=True)
    settings(other, shared)
    monkeypatch.setenv("J2_LIBRARY_DIR", str(other / "library"))
    return other


def _merge(shared, branch):
    run_git(shared.bare, "update-ref", "refs/heads/main", f"refs/heads/{branch}")      # a person merges the pull request


@pytest.mark.skipif(GIT is None, reason="git is not installed")
def test_a_shared_template_says_its_business_and_another_computer_offers_it_to_that_business_only(desk, tmp_path, monkeypatch):  # noqa: F811
    _, shared, data, library, opened, kw = desk
    L.store(_spec("Test page", PAGE_FIELDS))
    sent = _share(kw)
    assert sent["ok"] is True and _shared_spec(shared, sent["branch"], 1)["context"]["business"] == SHOP
    _merge(shared, sent["branch"])
    other = _another_computer(tmp_path, shared, monkeypatch)
    assert shared_library.sync(str(other), str(other / "library"))["counts"]["taken"] == 1
    assert [(c["template"], c["business"]) for c in wf_templates.cards("goal", "Work", SHOP)] == [("Test page@1", SHOP)]
    assert wf_templates.cards("goal", "Work", "Test Thread Store") == []
    t, rec = _route("Test page@1", _need())
    assert (rec["action"], rec["chosen_by"], t.name, t.version) == ("reused", "adaptation", "Test page", 1), rec["reason"]


@pytest.mark.skipif(GIT is None, reason="git is not installed")
def test_a_template_made_before_this_takes_its_business_from_the_librarys_record_and_a_shared_copy_without_one_does_not_block_it(desk, tmp_path, monkeypatch):  # noqa: F811
    _, shared, data, library, opened, kw = desk
    L.store(_spec("Test page", PAGE_FIELDS, site=None))
    first = _share(kw)
    assert _shared_spec(shared, first["branch"], 1)["context"]["business"] == L.NOT_RECORDED, "nothing here says who it was made for"
    _merge(shared, first["branch"])
    assert _share(kw, "run-b")["skipped"][0]["why"].startswith("This is already in the shared library")
    idx = L.index()                                                                     # what collecting the run writes: the business on the row and in meta.json
    idx["templates"][0]["versions"][0]["business"] = {"name": SHOP, "type": "not recorded"}
    L._save_index(idx)
    meta = os.path.join(L.vdir("goal", "Work", "test-page", 1), "meta.json")
    L._write(meta, {**L._read(meta), "business": {"name": SHOP, "type": "not recorded"}})
    other = _another_computer(tmp_path, shared, monkeypatch)
    shared_library.sync(str(other), str(other / "library"))
    assert L.template_business(L.index()["templates"][0]) is None
    monkeypatch.setenv("J2_LIBRARY_DIR", str(library))
    again = _share(kw, "run-c")
    assert again["ok"] is True and again["sent"][0]["version"] == 2 and _shared_spec(shared, again["branch"], 2)["context"]["business"] == SHOP
    _merge(shared, again["branch"])
    assert _share(kw, "run-d")["skipped"][0]["why"].startswith("This is already in the shared library"), "and only once"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(other / "library"))
    got = shared_library.sync(str(other), str(other / "library"))
    assert got["counts"] == {"taken": 2, "shared": 0, "refused": 0}
    assert [v["version"] for v in L.index()["templates"][0]["versions"]] == [1] and L.template_business(L.index()["templates"][0]) == SHOP


# ---- 2. the shape guard: a file field and the workflow's declared outputs --------------------------------------------------------
def test_the_second_computers_page_workflow_reuses_the_page_template_because_it_declares_the_test_file():
    L.store(_spec("Test page", PAGE_FIELDS, types={"exclusions": "list[string]"}))
    t, rec = _route("Test page@1", _need())
    assert (rec["action"], rec["rule"], rec["chosen_by"], t.name, t.version) == ("reused", "p", "adaptation", "Test page", 1), rec["reason"]
    assert "pick_rejected" not in rec and len(L.index()["templates"]) == 1, "no second template is made"
    fit = {f["field"]: f for f in rec["shape_fit"]}
    assert fit["test_file"] == {"field": "test_file", "by": "declared output", "output": "test_site/test_page.py"}
    assert fit["page_file"]["by"] == "fact word" and sorted(fit) == sorted(PAGE_FIELDS), "every other field fits as it did"


@pytest.mark.parametrize("outputs", [[], ["test_site/index.html"], ["test_site/notes.md"], ["test/index.html"]])
def test_the_same_pick_is_refused_when_the_workflow_declares_no_such_file(outputs):
    L.store(_spec("Test page", PAGE_FIELDS))
    _, rec = _route("Test page@1", _need(outputs))
    assert rec["action"] == "created" and rec["pick_rejected"][0]["why"] == "Test page@1 requires test_file, which this section does not hold"


def test_a_whole_page_template_is_still_refused_for_one_section_that_declares_a_test_file():
    L.store(_spec("Test page", PAGE_FIELDS))
    hours = _need(["test_site/hours.html", "test_site/test_hours.py"], ["The visit part says when the place is open"], wid="W-3")
    _, rec = _route("Test page@1", hours, fits=None)
    why = rec["pick_rejected"][0]["why"]
    assert rec["action"] == "created" and "which this section does not hold" in why
    assert "test_file" not in why and all(f in why for f in ("page_file", "opening_hours", "repair_steps", "services", "same_day_line")), why


@pytest.mark.parametrize("field, kind, outputs", [
    ("opening_hours", "string", ["site/opening_hours.html"]),        # names content: a file of that name is no ground
    ("services", "string", ["site/services.json"]),
    ("file", "string", ["site/file.txt"]),                            # says nothing about which file
    ("name_file", "string", ["site/name.txt"]),                       # only plain words
    ("test_data_file", "string", ["site/test_page.py", "site/data.csv"]),      # its words must be in ONE file's name
    ("style_file", "string", ["style/index.html"]),                   # a folder's name is not a file's
    ("test_file", "integer", ["site/test_page.py"]),                  # not a file's name by its type
])
def test_a_field_with_no_ground_is_still_refused_whatever_the_workflow_declares(field, kind, outputs):
    L.store(_spec("Test part", [field], types={field: kind}))
    _, rec = _route("Test part@1", _need(outputs, ["Something else is made up here"]), fits=None)
    assert rec["pick_rejected"][0]["why"] == f"Test part@1 requires {field}, which this section does not hold"


def test_the_declared_files_are_in_no_prompt_and_do_not_change_the_needs_fingerprint():
    need, seen = _need(), []
    assert need["_outputs"] == OUTPUTS and need["fingerprint"] == _need([])["fingerprint"]
    L.route(need, {"run": "r", "workflow": "W-1", "atom": "W-1.a1", "agent": "test"}, ask=lambda system, user, mock, schema: seen.append(system + user) or mock())
    assert seen and "test_page.py" not in seen[0]


def test_the_template_page_keeps_how_the_field_fit():
    from sutra_app.orchestrator.vault.template_detail import _choice
    fit = {"field": "test_file", "by": "declared output", "output": "test_site/test_page.py"}
    assert _choice({"chosen_by": "adaptation", "shape_fit": [fit]})["shape_fit"] == [{**fit, "words": []}]
