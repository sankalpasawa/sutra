"""D780 (P269): there is no type registry. Every brief builds on one path: a builder with tools writes a folder, code runs every check
type it has a runner for on that folder, and Adaptation declares what is built in the run (a name and a label), never in a store."""
import json
import os

import pytest

from test_engine_patches import fresh_j2

ENGINE = os.path.join(os.path.dirname(__file__), "..", "..", "sutra_app", "engine")
BRIEFS = {
    "page": ("A one-page site for Rosa's Bakery in Pune: the menu with prices, opening hours 8am to 6pm, and a contact form. "
             "It must work well on phones and feel warm."),
    "plan": "Write a one-page onboarding plan for a new support hire: their first week, day by day, and who they meet.",
    "script": "Build a Python script that renames the photos in a folder by the date each was taken, with a test.",
}


@pytest.fixture(scope="module")
def j2one(tmp_path_factory):
    base = tmp_path_factory.mktemp("j2-one")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        yield mod


NAMES = {"page": ("rosa_bakery_site", "Rosa's Bakery site"), "plan": ("onboarding_plan", "Onboarding plan"),
         "script": ("photo_renamer", "Photo renamer")}


def _run(j2one, tmp_path, monkeypatch, brief, n, named=None):
    monkeypatch.setattr(j2one.llm, "tools_on", lambda: True)
    run = j2one.J2Run(run_dir=tmp_path / "runs" / f"j2-20261221-120000-00{n:02d}")
    os.makedirs(run.dir, exist_ok=True)
    if named:      # what the offline Adaptation names for this brief (the live one reads the charter)
        run.mock_deliverables = [{"type": named[0], "new": {"label": named[1], "recommended_practice": False}}]
    run.post("user", brief)
    run._run()
    for _ in range(6):      # the mock team's scripted question (J2.d: the stories section): answered as the Requester would
        if not str(run.outcome or "").startswith("Paused"):
            break
        run.post("user", "Option 2")
        run._run()
    return run


def test_no_registry_file_is_left_in_the_engine():
    for f in ("types.json", "types.local.json"):
        assert not os.path.exists(os.path.join(ENGINE, "artifacts", f)), f


@pytest.mark.parametrize("kind", sorted(BRIEFS))
def test_every_brief_builds_on_the_one_path(j2one, tmp_path, monkeypatch, kind):
    run = _run(j2one, tmp_path, monkeypatch, BRIEFS[kind], sorted(BRIEFS).index(kind), NAMES[kind])
    assert run.goal and run.stamped, run.outcome
    assert run.folder and not run.doc, "one path: a folder build, never a page or a document form"
    d = json.loads((tmp_path / "runs" / os.path.basename(run.dir) / "deliverables.json").read_text())
    assert d["deliverables"] == [NAMES[kind][0]] == [run.output] and run.out["label"] == NAMES[kind][1]
    assert os.path.isdir(os.path.join(run.dir, NAMES[kind][0])), "its files are in a folder named for what it is"
    assert set(run.out["check_types"]) == set(j2one.CHECK_READS), "the same check runners for every brief"
    assert not (tmp_path / "types").exists() or not any((tmp_path / "types").iterdir()), "nothing is written to a type store"
    assert run.outcome and run.outcome.startswith("Done"), run.outcome



def test_a_run_that_declares_website_builds_its_folder_like_any_other_name(j2one, tmp_path, monkeypatch):
    """D785: "website" is a name a run may declare, not a page: its files go in its folder website/, no site/index.html is written, its
    audits are read with the one path's verdict, and the preset templates/website (the library's) gives it no sections."""
    run = _run(j2one, tmp_path, monkeypatch, BRIEFS["page"], 7, ("website", "Website"))
    assert run.output == "website" and run.folder and not run.doc
    assert os.path.isdir(os.path.join(run.dir, "website")) and os.listdir(os.path.join(run.dir, "website"))
    assert not os.path.exists(os.path.join(run.dir, "site", "index.html"))
    assert not j2one.j2_types.pre_d780(run.dir) and not hasattr(j2one, "is_page") and not hasattr(j2one, "page_audit")      # D785: no page reader is left
    assert run.audits and all(a.get("form") == "folder" for a in run.audits)
    assert j2one.j2_types.sections("website") == () and j2one.j2_types.id_prefixes("website") == {}
    assert j2one.j2_types.template("website") == () and j2one.j2_types.template_artifact("website", goal=True)[0] == j2one.j2_types.GOAL, \
        "the template library's website preset is library data: a run named website takes the goal generic like any other name"
    assert run.outcome and run.outcome.startswith("Done"), run.outcome
    j2one.j2_types.forget("website")      # the same run read in another process: still its folder, not a page
    assert j2one.j2_types.info("website")["file"] == "website/*"
    rec = j2one.j2_types.recorded(run.dir)["website"]
    assert rec["file"] == "website/*" and rec["form"] == "folder"


def test_no_code_path_opens_a_registry_file(tmp_path, monkeypatch):
    """Planted: from the engine's import on, any open of a file named types.json or types.local.json raises, a bogus one sits in the type
    store's folder, and a whole run still reaches Done: nothing reads a registry. (On the engine before D780 the import itself fails.)"""
    import builtins
    real_open, opened = builtins.open, []

    def guarded(file, *a, **k):
        if os.path.basename(str(file)) in ("types.json", "types.local.json"):
            opened.append(str(file))
            raise AssertionError(f"a registry file was opened: {file}")
        return real_open(file, *a, **k)
    (tmp_path / "types").mkdir(exist_ok=True)
    (tmp_path / "types" / "types.local.json").write_text('{"types": [{"name": "website", "form": "nonsense"}]}', encoding="utf-8")
    monkeypatch.setattr(builtins, "open", guarded)
    with fresh_j2(tmp_path, J2_TYPES_DIR=tmp_path / "types") as j2fresh:
        run = _run(j2fresh, tmp_path, monkeypatch, BRIEFS["page"], 9)
    assert not opened and run.outcome.startswith("Done"), (opened, run.outcome)


def test_the_one_rubric_names_the_deliverable_and_keeps_no_placeholder(j2one):
    """What test_rubric_fill_d751 proved for each type, proved on the one path: the rubric is filled with the run's own label."""
    j2one.j2_types.declare("photo_renamer", "Photo renamer")
    rubric = dict(j2one.j2_types.load("photo_renamer")["rubric"])
    assert "photo renamer" in rubric["A-1"] and not any("{" in t for t in rubric.values()) and "U-1" in rubric
