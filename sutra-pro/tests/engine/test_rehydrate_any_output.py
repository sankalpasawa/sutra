"""Named projects Phase 2, task 12 (R2.1, R2.7): a follow-up continues the last finished run of ANY output kind that has a charter and
workflows: project work (a single-file output) and a folder output (an app), not only a page or a document chain. A run that cannot be
continued still says why and starts fresh with the old files as reference."""
import json
from pathlib import Path

import pytest

from sutra_app.engine import rehydrate as rh

from test_engine_host import chat, j2, trace   # noqa: F401  (the J2 fixture)

FIRST = "j2-20261123-090000-aaaa"
SECOND = "j2-20261123-100000-bbbb"


def first_project_run(make_run_dir):
    from test_engine_project import BRIEF, QUIET, go
    run_dir = make_run_dir(run_id=FIRST, user_text=BRIEF, settings={**QUIET, "J2_OUTPUT": "project"})      # D473: project work is chosen
    go(run_dir)
    assert json.loads((run_dir / "summary.json").read_text())["status"] in ("done", "done_with_open_items")
    return run_dir


def test_a_finished_project_run_is_continued_not_started_fresh(j2, make_run_dir):
    from test_engine_project import QUIET, go
    first = first_project_run(make_run_dir)
    second = make_run_dir(run_id=SECOND, user_text="Also check the settings page title.", settings=QUIET, seed_from=FIRST)
    go(second)
    assert not trace(second, "seed.refused"), trace(second, "seed.refused")
    assert [m for m in chat(second) if m["text"].startswith(f"Continuing from run {FIRST}")]
    assert (second / "project.md").is_file() and (second / "goal.json").is_file()
    record = json.loads((second / "output.json").read_text())
    assert record["output"] == "project" and record["rule"] in ("owner", "followup")      # D473: no word chooses; the choice or the follow-up
    assert (first / "project.md").is_file()                              # the earlier run's folder is never written again


def test_check_source_accepts_a_single_output_run_and_lists_its_file(j2, make_run_dir):
    first = first_project_run(make_run_dir)
    found = rh.check_source(first)
    assert "project.md" in found["files"] and "chain" not in found


def test_a_stopped_run_is_continued_and_a_running_one_is_still_refused(j2, make_run_dir):      # D787
    first = first_project_run(make_run_dir)
    summary = json.loads((first / "summary.json").read_text())
    (first / "summary.json").write_text(json.dumps({**summary, "status": "stopped"}))
    assert "project.md" in rh.check_source(first)["files"]
    (first / "summary.json").write_text(json.dumps({**summary, "status": "running"}))
    with pytest.raises(rh.RehydrateRefused, match="did not finish"):
        rh.check_source(first)


def test_a_run_without_a_charter_is_still_refused(j2, make_run_dir):
    first = first_project_run(make_run_dir)
    (first / "goal.json").unlink()
    with pytest.raises(rh.RehydrateRefused, match="no charter"):
        rh.check_source(first)


def test_a_folder_output_run_is_continuable_with_its_whole_folder(j2, tmp_path, monkeypatch):
    """A folder output (form `agent`: an app a team built) continues too, with every file of its folder, configs included."""
    src = tmp_path / "src"
    for rel, text in {"pulse_app/main.py": "x", "pulse_app/config/pulse.json": "{}", "pulse_app/.env": "SECRET"}.items():
        (src / rel).parent.mkdir(parents=True, exist_ok=True)
        (src / rel).write_text(text)
    monkeypatch.setattr(rh, "_output_info", lambda kind, src=None: {"output": "folder", "folder": "pulse_app", "file": "pulse_app/*", "single": False})
    assert rh._continuable("pulse_app", src) is True
    assert rh._output_files(src, "pulse_app") == ["pulse_app/config/pulse.json", "pulse_app/main.py"]


def test_a_plain_document_without_its_chain_is_not_continuable(j2, monkeypatch):
    monkeypatch.setattr(rh, "_output_info", lambda kind, src=None: {"output": "file", "folder": None, "file": "prd.md", "single": False})
    assert rh._continuable("prd", None) is False


# ---- D776: the version of a folder output -----------------------------------------------------------------------------------------------

class FolderRun:
    """What `folder_version` reads of a run."""
    def __init__(self, text="the folder", output="folder", workflows=(), sites=()):
        self.out, self.workflows, self.sites, self._out_text = {"output": output}, list(workflows), list(sites), lambda: text


# mutation: take the number from the summary alone, or leave the earlier versions out -> red
@pytest.mark.parametrize("workflows, summary, versions", [
    ([{"status": "done", "version": 5}, {"status": "done", "version": 4}], {}, 5), ([{"status": "held", "version": 9}], {"site_versions": 2}, 2), ([], {}, 0),
    ([{"status": "done", "version": None}], {"site_versions": None}, 0)])
def test_a_continued_folder_run_has_the_versions_the_earlier_one_made(workflows, summary, versions):
    """Run j2-20261220-165929-1dc4: every file was there, the run said version 0, and three right items could never pass."""
    run = FolderRun(workflows=workflows)
    rh.folder_version(run, summary)
    assert run.sites == ["the folder"] * versions


def test_a_document_an_empty_folder_and_the_owners_edits():
    document = FolderRun(workflows=[{"status": "done", "version": 2}])
    document.out = {"output": "file", "sections": ["Goal"]}      # D841: the host's project document is the one output with sections
    rh.folder_version(document, {"site_versions": 2})
    assert document.sites == [], "a project document's versions are its files in site/"
    empty = FolderRun(text="", workflows=[{"status": "done", "version": 1}])
    rh.folder_version(empty, {})
    assert empty.sites == []
    edited = FolderRun(text="with my edit", sites=["old", "old"])
    rh.folder_version(edited)
    assert edited.sites == ["with my edit"] * 2, "the number stays, the text is the folder's"


def test_rehydrate_restores_it_from_the_files_it_copied(j2, tmp_path, monkeypatch):
    from types import SimpleNamespace
    src, new = tmp_path / "src", tmp_path / "new"
    (src / "tool").mkdir(parents=True)
    (src / "tool" / "main.py").write_text("print(1)")
    new.mkdir()
    rec = {"summary": {"site_versions": 3}, "files": ["tool/main.py"], "chat": [], "goal": {}, "workflows": [], "conflicts": [], "audits": [], "sections": [], "style": None, "sites": [],
           "calls_logged": [], "receipts": [], "realization": None, "mended": {}}
    monkeypatch.setattr(rh, "check_source", lambda src_dir: rec)      # D787: no `resume`, every ended run is continued
    monkeypatch.setattr(rh, "restore_documents", lambda run, src: None)
    run = SimpleNamespace(chat=[], status="idle", goal=None, dir=str(new), budget=0, past_workflows=[], out={"output": "folder"})
    run._out_text = lambda: (new / "tool" / "main.py").read_text()
    assert rh.rehydrate(run, str(src))["sites"] == 3 and run.sites[-1] == "print(1)"
