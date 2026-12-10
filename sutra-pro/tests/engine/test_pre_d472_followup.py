"""D591: a follow-up of a run made before 1 December 2026 (the document chain, D472 step 2).

A chain of documents (PRD, HLD, LLD, then perhaps the website) cannot be continued any more: its follow-up ends in plain words, never a crash or a
hang, and starts as a new run that has the old files as upstream (the way the host handles every refused follow-up). The folder
`fixtures/pre_d472/chain_with_site` is a mock run of the engine of 0.17.0 through the planning D472 kept for old runs (a PRD, HLD and LLD,
then the website), trimmed to the files that decide it (its calls, maps and word files left out; the run author scrubbed). Its documents stay readable: only continuing is gone. The other half of the same follow-up path is the
run that sent something after its product (`stage-<product>.json`), which was never continued either and now says why."""
import json
import shutil
from pathlib import Path

import pytest

from test_engine_host import BREW_LAB, QUIET, Running, chat, events, systems, trace
from test_engine_rehydrate import BREW_LAB, HOST_SENTINELS, j2, mock_mode, new_run, refused, say, tree_sha  # noqa: F401

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "pre_d472" / "chain_with_site"
OLD = "j2-20261104-100001-7f3a"
REASON = ("a run made as a chain of documents (PRD, HLD, LLD) can no longer be continued: this message starts a new run, "
          "and the documents of the old one are there to read")


@pytest.fixture
def source(tmp_path):
    """The recorded pre-D472 run, copied where a test may damage it."""
    copy = tmp_path / "source" / OLD
    shutil.copytree(FIXTURE, copy)
    return copy


def test_the_recorded_run_is_a_finished_chain_of_documents():
    """The fixture is what it says: a run that ended done, with the three documents, their record and a stage file for each stage."""
    summary = json.loads((FIXTURE / "summary.json").read_text())
    assert summary["status"] == "done" and summary["design_documents"]["requested"] == ["prd", "hld", "lld"]
    assert summary["design_documents"]["stages"] == ["prd", "hld", "lld", "website"]
    assert sorted(json.loads((FIXTURE / "documents.json").read_text())) == ["hld", "lld", "prd"]
    assert sorted(p.name for p in FIXTURE.glob("stage-*.json")) == ["stage-hld.json", "stage-lld.json", "stage-prd.json", "stage-website.json"]
    assert all((FIXTURE / f"{k}.md").read_text().startswith("#") for k in ("prd", "hld", "lld"))


def test_a_follow_up_of_a_chain_made_before_d472_is_refused_in_plain_words(j2, source, new_run):
    assert refused(new_run(), source) == REASON


def test_the_refusal_leaves_the_old_folder_as_it_was(j2, source, new_run):
    """`refused` also proves the new run is untouched; the old folder is read-only history."""
    before = tree_sha(source)
    refused(new_run(), source)
    assert tree_sha(source) == before


@pytest.mark.parametrize("name", ["documents.json", "stage-prd.json"])
def test_a_chain_is_refused_whichever_of_its_marks_is_left(j2, source, new_run, name):
    """The chain is told by its files and by the summary, so an edited or trimmed folder is still refused, never half read."""
    if name == "documents.json":
        for stage in source.glob("stage-*.json"):
            stage.unlink()
        summary = json.loads((source / "summary.json").read_text())
        del summary["design_documents"]
        (source / "summary.json").write_text(json.dumps(summary))
    else:
        (source / "documents.json").unlink()
        summary = json.loads((source / "summary.json").read_text())
        del summary["design_documents"]
        (source / "summary.json").write_text(json.dumps(summary))
    assert refused(new_run(), source) == (REASON if name == "documents.json" else SENT)


def test_only_the_summary_of_a_chain_is_enough_to_refuse_it(j2, source, new_run):
    for name in ["documents.json", *[p.name for p in source.glob("stage-*.json")]]:
        (source / name).unlink()
    assert refused(new_run(), source) == REASON


SEND_RUN = Path(__file__).resolve().parent / "fixtures" / "run_0_17_0" / "website_then_email"
SENT = "a run that sent something after its product is not continued: this message starts a new run"


def test_a_run_that_sent_something_after_its_product_says_so(j2, tmp_path, new_run):
    """`stage-<product>.json` is what a product followed by a send leaves (path 1 of D581). The folder is a run of the 0.17.0 engine (a website, then its
    email); that engine refused its follow-up too, with "the earlier run's document chain cannot be read (summary.json has no design_documents)": the
    refusal is the same, the words are now true."""
    copy = tmp_path / "source" / "j2-20261204-100001-7f3a"
    shutil.copytree(SEND_RUN, copy)
    assert (copy / "stage-website.json").is_file() and "design_documents" not in json.loads((copy / "summary.json").read_text())
    assert not (copy / "documents.json").exists() and json.loads((copy / "deliverables.json").read_text())["plan"]["sends"] == ["send_email"]
    assert refused(new_run(), copy) == SENT


# ---- the host: the follow-up a team sends ----------------------------------------------------------------------------------------
def test_the_host_starts_the_follow_up_as_a_new_run_with_the_old_documents_as_upstream_and_says_why(j2, make_run_dir, data_dir):
    old = data_dir / "departments" / "web" / "runs" / OLD
    shutil.copytree(FIXTURE, old)
    before = tree_sha(old)
    new = make_run_dir(run_id="j2-20261104-110000-aaaa", user_text=BREW_LAB, settings=QUIET, seed_from=OLD)
    assert Running(new, "--mock").wait() == 0, "the follow-up finishes: it neither crashes nor hangs"
    rows = events(new)
    assert rows[0]["t"] == "run.started" and rows[0]["seed"] == "fresh" and rows[-1]["status"] in ("done", "done_with_open_items"), (rows[0], rows[-1])
    line = f"Starting a new run. Your earlier files from run {OLD} are in upstream/{OLD}/ for reference. Reason: {REASON}."
    assert systems(new)[0] == line, systems(new)[:2]
    refusals = trace(new, "seed.refused")
    assert len(refusals) == 1 and REASON in json.dumps(refusals[0]), refusals
    copied = new / "upstream" / OLD
    assert (copied / "prd.md").read_bytes() == (old / "prd.md").read_bytes() and (copied / "documents.json").is_file()
    assert (copied / "hld.md").is_file() and (copied / "lld.md").is_file()
    assert tree_sha(old) == before, "the old run is never written again"
    assert not [m for m in chat(new) if "Continuing from run" in m["text"]]


def test_the_host_starts_the_follow_up_of_a_run_that_sent_something_as_a_new_run_too(j2, make_run_dir, data_dir):
    old = data_dir / "departments" / "web" / "runs" / "j2-20261204-100001-7f3a"
    shutil.copytree(SEND_RUN, old)
    new = make_run_dir(run_id="j2-20261204-110000-aaaa", user_text=BREW_LAB, settings=QUIET, seed_from=old.name)
    assert Running(new, "--mock").wait() == 0
    assert events(new)[0]["seed"] == "fresh" and events(new)[-1]["status"] in ("done", "done_with_open_items")
    assert systems(new)[0] == f"Starting a new run. Your earlier files from run {old.name} are in upstream/{old.name}/ for reference. Reason: {SENT}."
    assert (new / "upstream" / old.name / "goal.json").is_file() and (new / "upstream" / old.name / "site" / "v1.html").is_file() and not [m for m in chat(new) if "Continuing from run" in m["text"]]


# ---- the documents of the old run are still there to read ----------------------------------------------------------------------------
def saved(views, folder):
    return views.RunCtx("saved", folder.name, str(folder), str(folder.parent), None, views.MemoryPaths(str(folder.parent / "l"), str(folder.parent / "p")))


def test_the_old_chain_still_opens_in_every_reader_of_a_finished_run(j2, source):
    """What the refusal promises ("the documents of the old one are there to read"): the run is listed, its three documents are rows of the Documents
    group, they download as files, the state and the site open, and nothing raises. Only continuing was removed."""
    from sutra_app.engine import j2_artifacts, views
    ctx = saved(views, source)
    listing = j2_artifacts.listing(str(source))
    assert [r["file"] for r in listing["deliverables"]][:3] == ["prd.md", "hld.md", "lld.md"]
    groups = j2_artifacts.groups(str(source))["groups"]
    assert [r["id"] for r in next(g for g in groups if g["id"] == "documents")["rows"]] == ["prd", "hld", "lld"]
    assert sorted(json.loads(views.VIEWS["docs"](ctx, {}).body)) == ["hld", "lld", "prd"]
    for name in ("prd.md", "hld.md", "lld.md"):
        reply = views.file(ctx, {"name": name})
        assert reply.code == 200 and reply.body.startswith(b"#"), name
        assert j2_artifacts.served(str(source), name), name
    for view in ("state", "artifacts", "artifacts_groups", "audits", "map", "refs", "site", "runlist", "plan"):
        reply = views.VIEWS[view](ctx, {"key": "latest"} if view == "site" else {})
        assert reply.code == 200 and reply.body, view
    assert j2.saved_output(str(source)) == "website"


def test_a_document_of_the_old_chain_keeps_the_label_and_the_types_it_depended_on_that_its_own_run_recorded(j2, source):
    """D591 (review), a characterization: the registry no longer holds the three document types, so a run made by the app (it has an artifacts.json)
    shows them with the label and the types it depended on that its own rows record, not the type's name in words. A run with no artifacts.json (one the
    prototype engine made) has nothing to read them from: its labels are the names in words and it has no edges (the decision says so)."""
    from sutra_app.engine import j2_artifacts
    listing = j2_artifacts.listing(str(source))["deliverables"]
    by = {r["type"]: r for r in listing}
    assert by["prd"]["label"] == "Website product requirements" and by["hld"]["label"] == "Website high-level design"
    assert by["prd"]["depends_on"] == [] and by["hld"]["depends_on"] == ["prd"] and by["lld"]["depends_on"] == ["prd", "hld"]
    assert by["lld"]["depends_on_labels"] == ["Website product requirements", "Website high-level design"]


def test_a_recorded_type_takes_its_dependencies_from_the_row_by_name_only_and_never_from_a_value_that_is_not_a_name(j2, tmp_path):
    run = tmp_path / "run"
    run.mkdir()
    (run / "documents.json").write_text(json.dumps({"memo": {"file": "memo.md"}}))
    (run / "artifacts.json").write_text(json.dumps({"rows": [{"type": "memo", "kind": "type", "form": "document", "name": "A memo", "file": "memo.md",
                                                              "depends_on": ["brief", "../x", 3, "has space"]}]}))
    got = j2.j2_types.recorded(str(run))["memo"]
    assert got["depends_on"] == ["brief"] and got["label"] == "A memo"
    (run / "artifacts.json").write_text(json.dumps({"rows": [{"type": "memo", "kind": "type", "form": "document", "name": "A memo", "file": "memo.md"}]}))
    assert j2.j2_types.recorded(str(run))["memo"]["depends_on"] == [], "a row that records none gives none"
