"""D591: a follow-up of a run made before 1 December 2026 (the document chain, D472 step 2). D785: every run saved before D780 (a page run, a
chain of documents) opens read-only as its files and its report, and is not continued.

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
REASON = "this run was saved before D780, so it opens read-only as its files and report: this message starts a new run"      # D785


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
    assert refused(new_run(), source) == REASON      # D785: what is left (its saved page, site/v7.html) still marks it as saved before D780


def test_only_the_summary_of_a_chain_is_enough_to_refuse_it(j2, source, new_run):
    for name in ["documents.json", *[p.name for p in source.glob("stage-*.json")]]:
        (source / name).unlink()
    assert refused(new_run(), source) == REASON


SEND_RUN = Path(__file__).resolve().parent / "fixtures" / "run_0_17_0" / "website_then_email"
SENT = "a run that sent something after its product is not continued: this message starts a new run"


def test_a_run_that_sent_something_after_its_page_is_refused_as_saved_before_d780(j2, tmp_path, new_run):
    """`stage-<product>.json` is what a product followed by a send leaves (path 1 of D581). The folder is a run of the 0.17.0 engine (a website, then its
    email); that engine refused its follow-up too. D785: its saved page (site/v1.html) marks it as saved before D780, which is said first; a run of
    the one path that sent something says SENT (test_engine_rehydrate)."""
    copy = tmp_path / "source" / "j2-20261204-100001-7f3a"
    shutil.copytree(SEND_RUN, copy)
    assert (copy / "stage-website.json").is_file() and "design_documents" not in json.loads((copy / "summary.json").read_text())
    assert not (copy / "documents.json").exists() and json.loads((copy / "deliverables.json").read_text())["plan"]["sends"] == ["send_email"]
    assert refused(new_run(), copy) == REASON
    (copy / "site" / "v1.html").unlink()
    assert refused(new_run(), copy) == SENT, "without its page it is a run that sent something after its product"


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
    assert systems(new)[0] == f"Starting a new run. Your earlier files from run {old.name} are in upstream/{old.name}/ for reference. Reason: {REASON}."
    assert (new / "upstream" / old.name / "goal.json").is_file() and not [m for m in chat(new) if "Continuing from run" in m["text"]]
    assert not (new / "upstream" / old.name / "site").exists(), "D785: the page of a run saved before D780 is no upstream seed (it stays in its run)"


# ---- the old run still opens, read-only, as its files and its report (D785) ----------------------------------------------------------
def saved(views, folder):
    return views.RunCtx("saved", folder.name, str(folder), str(folder.parent), None, views.MemoryPaths(str(folder.parent / "l"), str(folder.parent / "p")))


@pytest.mark.parametrize("fixture", [FIXTURE, FIXTURE.parent / "chain_docs_only", SEND_RUN], ids=["chain_with_site", "chain_docs_only", "website_then_email"])
def test_a_run_saved_before_d780_opens_as_its_files_and_its_report(j2, tmp_path, fixture):
    """D785 (ask 4 of the run): the owner's decision for a run saved before D780. It is listed, it opens, its chat shows, its files are listed
    and served through the Files pane (`/api/artifacts`, `/api/artifact`, `/view`), and its summary and its report are there to read. Its page,
    documents, sections and screenshots are not read as such any more. Each recorded fixture is copied and read; nothing is written to it."""
    from sutra_app.engine import views
    source = tmp_path / "runs" / f"j2-20261104-1000{len(fixture.name):02d}-7f3a"      # a run's folder name, as the run list reads it
    shutil.copytree(fixture, source)
    before = tree_sha(source)
    ctx = saved(views, source)
    assert j2.j2_types.pre_d780(str(source))
    assert [r["id"] for r in j2.list_runs(runs_dir=str(source.parent))] == [source.name], "listed"
    state = json.loads(views.VIEWS["state"](ctx, {}).body)
    assert state["status"] == "saved" and [m for m in state["chat"] if m.get("who") == "user"], "it opens and shows its chat"
    assert not {"page", "docset", "docset_files", "style"} & set(state) and state["doc"] is False
    on_disk = sorted(p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file())
    listing = json.loads(views.VIEWS["artifacts"](ctx, {}).body)
    rows = listing["deliverables"] + listing["records"]
    assert sorted(r["file"] for r in rows) == on_disk, "every file of the run is listed, once"
    assert {r["file"] for r in listing["records"]} >= {"summary.json", "chat.jsonl", "goal.json"}
    assert next(r for r in rows if r["file"] == "summary.json")["label"] == "Run summary"
    for r in rows:
        reply = views.VIEWS["artifact"](ctx, {"name": r["file"]})
        assert reply.code == 200 and reply.body == (source / r["file"]).read_bytes(), r["file"]
    md = next(r["file"] for r in listing["deliverables"] if r["file"].endswith(".md") or r["file"].endswith(".html"))
    assert views.VIEWS["view"](ctx, {"name": md}).code == 200
    site = views.VIEWS["site"](ctx, {"key": "latest"})
    assert site.code == 200 and "The files of this run" in site.body, "no page of its own: its files"
    for view in ("artifacts_groups", "artifacts_tree", "audits", "map", "refs", "runlist", "plan", "docs", "timing"):
        assert views.VIEWS[view](ctx, {}).code in (200, 404), view      # 404: no timing recorded
    assert tree_sha(source) == before, "read-only"
    (source / "report.md").write_text("# Run report\n\nDone.\n", encoding="utf-8")      # the report every run writes at its end, when it has one
    listing = json.loads(views.VIEWS["artifacts"](ctx, {}).body)
    report = next(r for r in listing["records"] if r["file"] == "report.md")
    assert report["label"] == "Run report" and views.VIEWS["artifact"](ctx, {"name": "report.md"}).body.startswith(b"# Run report")


# D785: test_the_old_chain_still_opens_in_every_reader_of_a_finished_run rewritten as test_a_run_saved_before_d780_opens_as_its_files_and_its_report
# D785: test_a_document_of_the_old_chain_keeps_the_label_and_the_types_it_depended_on_that_its_own_run_recorded retired: a run saved before D780 lists its files, not its document types
# D785: test_a_recorded_type_takes_its_dependencies_from_the_row_by_name_only_and_never_from_a_value_that_is_not_a_name retired: the documents record of runs saved before D472 is no longer read as types
