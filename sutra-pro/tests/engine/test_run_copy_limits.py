"""Every host copy of a run folder is held to the step's own limits (D612, review round 8; `engine/file_cap.RunCopy`).

A builder's shell can make a sparse file of 200 GiB, or thousands just under any per-file limit, that take no disk. Round 7 limited one file at a time, and only in `site/` and `artifacts/`: a folder output
(`documents/`) was copied whole by the continued run, and many files under the limit were all copied. These tests make such folders and measure what each copy writes. The other side is held too: what the host
itself wrote (the product's history, the run's records) is not dropped for being large in all.
"""
from __future__ import annotations

import errno
import json
import os
import types
from pathlib import Path

import pytest

from test_engine_patches import j2ft  # noqa: F401
from test_engine_rehydrate import j2, mock_mode, new_run  # noqa: F401

from sutra_app import linksafe
from sutra_app.connectors import shell_sweep
from sutra_app.engine import rehydrate as R
from sutra_app.engine.file_cap import RunCopy, builder_folders_of
from sutra_app.engine.host import export, loop

LIMIT = 100_000
RUN = "j2-20261210-090000-aaaa"
SPARSE_KNOWN = hasattr(os.stat_result, "st_blocks")
sparse_aware = pytest.mark.skipif(not SPARSE_KNOWN, reason="this system does not say what a file takes on disk (no builder shell is offered there, D571)")


@pytest.fixture(autouse=True)
def limits(monkeypatch):
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", str(LIMIT))
    monkeypatch.setenv("J2_AGENT_MAX_FILES", "20")


def sparse(path: Path, size: int) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "wb") as handle:
        handle.truncate(size)
    return path


def real(path: Path, size: int) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"x" * size)
    return path


def under(folder: Path) -> tuple[int, int]:
    """(files, bytes) below `folder`."""
    files = [p for p in Path(folder).rglob("*") if p.is_file()]
    return len(files), sum(p.stat().st_size for p in files)


def source_run(folder: Path, output: str) -> Path:
    """The smallest finished run of `output` that `rehydrate` continues."""
    folder.mkdir(parents=True)
    (folder / "chat.jsonl").write_text(json.dumps({"meta": True, "output": output}) + "\n" + json.dumps({"who": "user", "text": "go"}) + "\n")
    (folder / "summary.json").write_text(json.dumps({"status": "done", "output_type": output}))
    (folder / "goal.json").write_text("{}")
    (folder / "workflows.json").write_text("[]")
    return folder


# ---- the continued run ---------------------------------------------------------------------------------------------------------------------------------
def test_a_continued_folder_output_does_not_copy_a_sparse_file_of_its_own_folder(j2, new_run, tmp_path):
    """The round 8 finding: `documents/big.bin`, 1 GiB sparse, was copied whole (1 GiB written)."""
    src = source_run(tmp_path / "old", "documents")
    sparse(src / "documents" / "big.bin", 1 << 30)
    real(src / "documents" / "deep" / "er" / "notes.md", 50)
    follow = new_run()
    info = follow.rehydrate(src)
    assert [item["path"] for item in info["left_out"]] == ["documents/big.bin"] and str(LIMIT) in info["left_out"][0]["why"]
    assert not (Path(follow.dir) / "documents" / "big.bin").exists()
    assert (Path(follow.dir) / "documents" / "deep" / "er" / "notes.md").stat().st_size == 50


def test_many_files_each_under_the_limit_do_not_pass_the_folders_limit_in_all(j2, new_run, tmp_path):
    """300 sparse files of exactly one file's limit take no disk; the copy holds no more than the step would have accepted, and keeps the small real files first."""
    src = source_run(tmp_path / "old", "documents")
    for i in range(300):
        sparse(src / "documents" / f"a{i:03d}.bin", LIMIT)
    for i in range(5):
        real(src / "documents" / f"z{i}.md", 100)
    follow = new_run()
    info = follow.rehydrate(src)
    count, size = under(Path(follow.dir) / "documents")
    assert size <= LIMIT and count == 5, (count, size)
    assert len(info["left_out"]) == 300 and all(str(LIMIT) in item["why"] for item in info["left_out"])
    assert sorted(p.name for p in (Path(follow.dir) / "documents").iterdir()) == [f"z{i}.md" for i in range(5)]


def test_the_folder_holds_no_more_files_than_a_step_may(j2, new_run, tmp_path):
    src = source_run(tmp_path / "old", "documents")
    for i in range(50):
        real(src / "documents" / f"f{i:02d}.txt", 3)
    follow = new_run()
    info = follow.rehydrate(src)
    assert under(Path(follow.dir) / "documents")[0] == 20 and len(info["left_out"]) == 30
    assert all("20 files" in item["why"] for item in info["left_out"])


def test_the_single_output_file_takes_the_limit_of_one_file(j2, new_run, tmp_path, monkeypatch):
    monkeypatch.setattr(R, "_output_info", lambda kind, src=None: {"output": "file", "folder": None, "file": "report.md", "single": True})
    src = source_run(tmp_path / "old", "documents")
    sparse(src / "report.md", 50 * LIMIT)
    follow = new_run()
    info = R.rehydrate(follow, src)
    assert [item["path"] for item in info["left_out"]] == ["report.md"] and not (Path(follow.dir) / "report.md").exists()


def test_the_products_history_is_all_brought_along_though_it_is_larger_than_one_folder_may_be(j2, new_run, tmp_path):
    """The other side: versions and screenshots the host wrote are real files. A follow-up of many versions passes a step's byte and file limits and loses nothing."""
    src = source_run(tmp_path / "old", "website")
    for i in range(1, 31):
        real(src / "site" / f"v{i}.html", LIMIT // 5)
        real(src / "site" / "shots" / f"v{i}.png", LIMIT // 2)
    follow = new_run()
    info = follow.rehydrate(src)
    assert info["left_out"] == [] and under(Path(follow.dir) / "site") == (60, 30 * (LIMIT // 5) + 30 * (LIMIT // 2))


@sparse_aware
def test_sparse_files_in_the_products_history_add_no_more_than_one_folder_to_the_disk(j2, new_run, tmp_path):
    src = source_run(tmp_path / "old", "website")
    for i in range(100):
        sparse(src / "site" / f"s{i:03d}.bin", LIMIT)
        sparse(src / "artifacts" / f"s{i:03d}.bin", LIMIT)
    real(src / "site" / "v1.html", 40)
    follow = new_run()
    info = follow.rehydrate(src)
    assert under(Path(follow.dir) / "site")[1] <= LIMIT + 40 and under(Path(follow.dir) / "artifacts")[1] <= LIMIT
    assert len(info["left_out"]) == 198 and (Path(follow.dir) / "site" / "v1.html").is_file()


def test_a_version_over_the_limit_is_never_loaded_into_memory(j2, tmp_path):
    src = source_run(tmp_path / "old", "website")
    sparse(src / "site" / "v1.html", 1 << 30)
    with pytest.raises(R.RehydrateRefused, match="cannot be read"):
        R.check_source(src)


def test_an_output_type_named_like_a_folder_of_the_hosts_is_still_the_builders(tmp_path):
    """The run's own records say which folder the builder built in: a type called `inputs` does not turn its folder into one without a limit."""
    src = source_run(tmp_path / "old", "inputs")
    assert builder_folders_of(src) == {"inputs"}
    assert RunCopy(builder_folders_of(src)).kind("inputs/a") == "builder"
    assert [RunCopy().kind(rel) for rel in ("inputs/a", "upstream/r/a", "run_output/rr/result/a", "site/a", "artifacts/a", "out/a", "documents/a", "dry_run/w1/work/a", "calls.jsonl")] \
        == ["given", "given", "given", "published", "published", "builder", "builder", "builder", "record"]


def test_a_limit_that_is_no_number_is_the_default(monkeypatch):
    for value in ("", "none", "0", "-3"):
        monkeypatch.setenv("J2_AGENT_MAX_FILES", value)
        assert RunCopy().files == 200, value


# ---- the host's other copies: upstream, seed, the owner's project folder -------------------------------------------------------------------------------
def host_like(tmp: Path):
    upstream = tmp / "follow" / "upstream"
    traces: list = []
    me = types.SimpleNamespace(paths=types.SimpleNamespace(upstream_dir=upstream, data_dir=tmp / "data", dept_id="web"), trace=lambda *a, **k: traces.append(a),
                               task=types.SimpleNamespace(seed_from=RUN, upstream=[]))
    for name in ("_copy_upstream_file", "_copy_seed_files", "_upstream_line"):
        setattr(me, name, types.MethodType(getattr(loop.Host, name), me))
    return me, upstream, traces


def test_the_upstream_copy_of_another_teams_folder_takes_the_folders_limits_in_all(tmp_path):
    me, upstream, traces = host_like(tmp_path)
    root = tmp_path / "data" / "departments" / "web" / "runs" / RUN
    names = []
    for i in range(100):
        sparse(root / "documents" / f"a{i:03d}.bin", LIMIT)
        names.append(f"documents/a{i:03d}.bin")
    real(root / "documents" / "zz.md", 30)
    me.task.upstream = [{"run_id": RUN, "title": "Docs", "files": [*names, "documents/zz.md"]}]
    line = me._upstream_line()
    assert under(upstream / RUN)[1] <= LIMIT and "documents/zz.md" in line
    assert len([t for t in traces if t[0] == "upstream.skipped"]) == 100


@sparse_aware
def test_the_seed_copy_adds_no_more_than_one_folder_to_the_disk_and_keeps_the_history(tmp_path):
    me, upstream, traces = host_like(tmp_path)
    old = source_run(tmp_path / "old", "website")
    for i in range(100):
        sparse(old / "site" / f"s{i:03d}.bin", LIMIT)
    for i in range(1, 11):
        real(old / "site" / f"v{i}.html", LIMIT // 2)
    me._copy_seed_files(old, upstream / RUN)
    assert under(upstream / RUN / "site")[1] <= 10 * (LIMIT // 2) + LIMIT
    assert all((upstream / RUN / "site" / f"v{i}.html").is_file() for i in range(1, 11))
    assert [t for t in traces if t[0] == "upstream.skipped" and "99 file(s)" in t[1]["reason"]]


def test_the_export_into_the_project_folder_takes_the_folders_limits_in_all(tmp_path):
    run, folder = source_run(tmp_path / "run", "documents"), tmp_path / "mine"
    folder.mkdir()
    for i in range(100):
        sparse(run / "documents" / f"a{i:03d}.bin", LIMIT)
    real(run / "documents" / "zz.md", 30)
    result = export.export_run(run, folder, RUN, [{"file": "documents/*", "form": "notes"}])
    assert under(folder / "documents")[1] <= LIMIT and "documents/zz.md" in result.new
    assert len(result.failed) == 100 and result.failed == sorted(result.failed)


# ---- the copies the engine makes -----------------------------------------------------------------------------------------------------------------------
def test_a_pages_folder_is_copied_into_site_within_the_folders_limits(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / RUN)
    run._apply_output("website")
    out = Path(run._out_dir())
    real(out / run._main_file(), 100)
    for i in range(100):
        sparse(out / f"s{i:03d}.bin", LIMIT)
    run._publish_out("<!doctype html><title>t</title>")
    assert under(Path(run.dir) / "site")[1] <= LIMIT + 200


def test_the_copy_of_a_builders_folder_beside_it_takes_the_cap_in_all(j2ft, tmp_path):
    """The test rerun's copy: each file was held to the cap, so many sparse files just under it were all copied."""
    src = tmp_path / "built"
    for i in range(10):
        sparse(src / f"s{i}.bin", 1000)
    left = j2ft.copy_builder_folder(str(src), str(tmp_path / "copy"), cap=2500)
    assert under(tmp_path / "copy") == (2, 2000) and len(left) == 8


# ---- the copying itself ---------------------------------------------------------------------------------------------------------------------------------
def test_a_file_that_grows_while_it_is_copied_is_refused_and_leaves_nothing(tmp_path):
    root = tmp_path / "root"
    real(root / "a.bin", 3_000_000)

    def lying(status):
        os.truncate(root / "a.bin", 6_000_000)      # grows after the open file was judged
        return 3_000_000
    with pytest.raises(OSError) as raised:
        linksafe.copy_file(str(root), str(root / "a.bin"), str(tmp_path / "copy"), admit=lying)
    assert raised.value.errno == errno.EFBIG and not (tmp_path / "copy").exists()


def test_copy_tree_holds_its_totals(tmp_path):
    src = tmp_path / "src"
    for i in range(10):
        real(src / f"f{i}.txt", 100)
    assert len(linksafe.copy_tree(str(src), str(tmp_path / "a"), max_total=350)) == 7 and under(tmp_path / "a") == (3, 300)
    assert len(linksafe.copy_tree(str(src), str(tmp_path / "b"), max_files=4)) == 6 and under(tmp_path / "b")[0] == 4


# ---- a builder's folder that is itself a link -----------------------------------------------------------------------------------------------------------
def test_a_builder_folder_that_became_a_link_is_not_followed(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / RUN)
    run._apply_output("website")
    theirs = tmp_path / "theirs"
    real(theirs / ".claude" / "settings.json", 2)
    cwd = Path(run._out_dir())
    cwd.parent.mkdir(parents=True, exist_ok=True)
    cwd.symlink_to(theirs, target_is_directory=True)
    monkeypatch.setattr(j2ft.llm, "tools_on", lambda: True)
    monkeypatch.setattr(j2ft.llm, "MOCK", True)
    run.out = {**run.out, "tools": ["Bash"], "allow": []}
    run._tool_record({"cwd": str(cwd), "root": run.dir, "max_files": 20, "max_bytes": LIMIT}, {})
    assert (theirs / ".claude" / "settings.json").is_file(), "the other place's .claude is not removed through the link"
    tools = run._builder_tools()
    assert not cwd.is_symlink() and cwd.is_dir() and tools["cwd"] == str(cwd) and (theirs / ".claude" / "settings.json").is_file()


def test_the_router_removes_a_linked_builder_folder_instead_of_sweeping_what_it_names(tmp_path):
    from sutra_app.connectors import router
    theirs = tmp_path / "theirs"
    theirs.mkdir()
    os.mkfifo(theirs / "their-pipe")
    (tmp_path / "out").symlink_to(theirs, target_is_directory=True)
    router.Router._sweep_after_shell(types.SimpleNamespace(confined_shell=True, cwd=str(tmp_path / "out")))
    assert (theirs / "their-pipe").exists() and (tmp_path / "out").is_dir() and not (tmp_path / "out").is_symlink()


def test_the_sweep_never_runs_over_the_home_folder(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    os.mkfifo(home / "pipe")
    monkeypatch.setenv("HOME", str(home))
    assert shell_sweep.sweep(str(home)) == [] and (home / "pipe").exists()
