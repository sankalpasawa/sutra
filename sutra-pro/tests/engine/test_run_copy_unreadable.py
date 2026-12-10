"""A file a builder's shell made unreadable does not stop the host's copies of a run (D612, review round 9).

`chmod 000` on its own file, `chmod 600` on its own folder (no search right) or folders nested past the path limit made a continued run be refused, and the export into the project folder and the upstream and
seed copies fail or stop. Each is now left out by name; a destination that cannot be written is still a failure.
"""
from __future__ import annotations

import errno
import os
import types
from pathlib import Path

import pytest

from test_engine_rehydrate import j2, mock_mode, new_run  # noqa: F401
from test_run_copy_limits import RUN, host_like, source_run

from sutra_app import linksafe
from sutra_app.engine import rehydrate as R
from sutra_app.engine.file_cap import unreadable
from sutra_app.engine.host import export
from sutra_app.ops import exporter
from tests.unreadable_folders import KINDS, left, needs_rights

pytestmark = needs_rights


@pytest.mark.parametrize("kind", KINDS)
def test_a_continued_run_leaves_an_unreadable_file_out_by_name_and_brings_the_rest(j2, new_run, tmp_path, kind):
    src = source_run(tmp_path / "old", "documents")
    (src / "documents").mkdir()
    (src / "documents" / "ok.md").write_text("ok", encoding="utf-8")
    with left(src / "documents", kind) as (entry, _):
        follow = new_run()
        info = follow.rehydrate(src)
    assert [item["path"] for item in info["left_out"]] == [f"documents/{entry}"] and "cannot be read" in info["left_out"][0]["why"]
    assert (Path(follow.dir) / "documents" / "ok.md").read_text(encoding="utf-8") == "ok"
    assert "cannot be read" in R.left_out_line(info["left_out"])


def test_a_continued_run_is_still_refused_when_the_new_folder_cannot_be_written(j2, new_run, tmp_path, monkeypatch):
    src = source_run(tmp_path / "old", "documents")
    (src / "documents").mkdir()
    (src / "documents" / "ok.md").write_text("ok", encoding="utf-8")

    def no_right(*a, **k):
        raise PermissionError(errno.EACCES, "Permission denied")
    monkeypatch.setattr(linksafe, "copy_file", no_right)
    with pytest.raises(R.RehydrateRefused, match="could not be copied"):
        R.rehydrate(new_run(), src)
    assert unreadable(src, src / "documents" / "ok.md") == "", "the source itself reads"


@pytest.mark.parametrize("kind", KINDS)
def test_the_upstream_copy_takes_the_other_files(tmp_path, kind):
    me, upstream, traces = host_like(tmp_path)
    root = tmp_path / "data" / "departments" / "web" / "runs" / RUN
    (root / "documents").mkdir(parents=True)
    (root / "documents" / "zz.md").write_text("ok", encoding="utf-8")
    with left(root / "documents", kind) as (_, file):
        me.task.upstream = [{"run_id": RUN, "title": "Docs", "files": [f"documents/{file}", "documents/zz.md"]}]
        line = me._upstream_line()
    assert "documents/zz.md" in line and (upstream / RUN / "documents" / "zz.md").is_file()
    assert [t for t in traces if t[0] == "upstream.skipped"]


@pytest.mark.parametrize("kind", KINDS)
def test_the_seed_copy_takes_the_other_files(tmp_path, kind):
    me, upstream, traces = host_like(tmp_path)
    old = source_run(tmp_path / "old", "website")
    (old / "site").mkdir()
    for name in ("a.html", "zz.html"):      # one before and one after the unreadable entry in name order
        (old / "site" / name).write_text("ok", encoding="utf-8")
    with left(old / "site", kind):
        me._copy_seed_files(old, upstream / RUN)
    assert (upstream / RUN / "site" / "a.html").is_file() and (upstream / RUN / "site" / "zz.html").is_file()
    assert not [t for t in traces if t[0] == "seed.refused"], "one unreadable file does not end the copy"


@pytest.mark.parametrize("kind", KINDS)
def test_the_export_into_the_project_folder_writes_the_other_files(tmp_path, kind):
    run, folder = source_run(tmp_path / "run", "documents"), tmp_path / "mine"
    folder.mkdir()
    (run / "documents").mkdir()
    (run / "documents" / "zz.md").write_text("ok", encoding="utf-8")
    with left(run / "documents", kind):
        result = export.export_run(run, folder, RUN, [{"file": "documents/*", "form": "notes"}])
    assert "documents/zz.md" in result.new and (folder / "documents" / "zz.md").is_file()


@pytest.mark.parametrize("copy", ["continued run", "team export"])
def test_a_name_the_copys_longer_folder_cannot_take_is_left_out_too(tmp_path, copy):
    """A builder chooses the names and the depth: a file that is readable where it lies can be past the path limit below the copy's own, longer, folder."""
    src, dst = tmp_path / "s", tmp_path / ("d" * 120) / "to"
    (src / "documents").mkdir(parents=True)
    dst.mkdir(parents=True)
    limit = os.pathconf(src, "PC_PATH_MAX")
    deep, here = "documents", len(os.path.realpath(src / "documents"))
    while limit - here > 140:
        deep, here = deep + "/" + "n" * 60, here + 61
    long_name = f"{deep}/{'f' * (limit - here - 20)}"      # fits below `src`, not below `dst`
    for rel in ("documents/ok.md", long_name):
        (src / rel).parent.mkdir(parents=True, exist_ok=True)
        (src / rel).write_text("ok", encoding="utf-8")
    if copy == "continued run":
        left_out = R._copy(src, dst, ["documents/ok.md", long_name], builder=["documents"])
    else:
        left_out = []
        exporter._copy_tree(src, dst, left_out=left_out)
    assert [item["path"] for item in left_out] == [long_name] and "too long" in left_out[0]["why"]
    assert (dst / "documents" / "ok.md").read_text(encoding="utf-8") == "ok"
