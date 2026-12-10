"""Review round 5 (D612, patch P143): the host reads, copies and one WRITE of a builder's folder that round 4 still did by name.

A process the shell leaves running can plant a link or a pipe at any moment, also after the router's sweep and between a host's check and its open. Every test plants what such a process would plant, or makes
the swap by hand exactly between the host's check and its open, and shows the host neither follows nor waits on it. The fake secret is a file the test makes itself.
"""
from __future__ import annotations

import errno
import hashlib
import json
import os
import shutil
import sys
import types
from pathlib import Path

import pytest

from sutra_app import linksafe
from sutra_app.engine import j2, j2_artifacts, j2_template_lib, rehydrate, runenv, views
from test_linksafe import SECRET, area, bound, fake_run, must_return_within, reuse_area, sparse  # noqa: F401


def swap_to_link(path, target):
    path = Path(path)
    if path.exists() or path.is_symlink():
        path.unlink()
    path.symlink_to(target)


def swap_when_opened(monkeypatch, path, target):
    """The name is plain when the host checks it and a link when the host opens it: the swap is made right before the open, wherever the host opens (shutil's copyfile, linksafe's own open)."""
    done = []
    real_copyfile, real_open = shutil.copyfile, linksafe.open_regular

    def swap():
        if not done:
            done.append(1)
            swap_to_link(path, target)

    def copyfile(src, dst, *a, **k):
        if os.fspath(src) == os.fspath(path):
            swap()
        return real_copyfile(src, dst, *a, **k)

    def open_regular(root, p, **k):
        if os.fspath(p) == os.fspath(path):
            swap()
        return real_open(root, p, **k)
    monkeypatch.setattr(shutil, "copyfile", copyfile)
    monkeypatch.setattr(linksafe, "open_regular", open_regular)
    return done


def no_secret_below(folder):
    return not any(SECRET in p.read_text(encoding="utf-8", errors="ignore") for p in Path(folder).rglob("*") if p.is_file() and not p.is_symlink())


# ---- linksafe: write_bytes ------------------------------------------------------------------------------------------------------------------

def test_write_bytes_writes_a_new_file_and_replaces_a_plain_one(area):
    tmp, run, out = area
    linksafe.write_bytes(str(out), str(out / "a.docx"), b"one")
    linksafe.write_bytes(str(out), str(out / "a.docx"), b"two")
    assert (out / "a.docx").read_bytes() == b"two" and sorted(os.listdir(out)) == ["a.docx"]          # no temp file stays


def test_write_bytes_replaces_a_link_on_the_name_and_never_writes_through_it(area):
    """python-docx's `save(path)` opened the name for writing: a link there truncated the file it pointed to (any file the app can write)."""
    tmp, run, out = area
    victim = tmp / "victim.txt"
    victim.write_text("OWNER-FILE", encoding="utf-8")
    (out / "brief.docx").symlink_to(victim)
    linksafe.write_bytes(str(out), str(out / "brief.docx"), b"PKnew")
    assert victim.read_text(encoding="utf-8") == "OWNER-FILE"
    assert not (out / "brief.docx").is_symlink() and (out / "brief.docx").read_bytes() == b"PKnew"


def test_write_bytes_replaces_a_pipe_on_the_name_and_does_not_wait(area):
    tmp, run, out = area
    os.mkfifo(out / "brief.docx")
    with must_return_within():
        linksafe.write_bytes(str(out), str(out / "brief.docx"), b"PKnew")
    assert (out / "brief.docx").read_bytes() == b"PKnew"


def test_write_bytes_refuses_a_link_in_a_folder_above_the_file(area):
    tmp, run, out = area
    (tmp / "elsewhere").mkdir()
    (out / "sub").symlink_to(tmp / "elsewhere", target_is_directory=True)
    with pytest.raises(OSError):
        linksafe.write_bytes(str(out), str(out / "sub" / "x.docx"), b"data")
    with pytest.raises(OSError):
        linksafe.write_bytes(str(out), str(out / "sub" / "x.docx"), b"data", parents=True)
    assert os.listdir(tmp / "elsewhere") == []


def test_write_bytes_makes_missing_folders_only_when_asked_and_refuses_a_path_outside(area):
    tmp, run, out = area
    with pytest.raises(OSError):
        linksafe.write_bytes(str(out), str(out / "a" / "b.txt"), b"x")
    linksafe.write_bytes(str(out), str(out / "a" / "b.txt"), b"x", parents=True)
    assert (out / "a" / "b.txt").read_bytes() == b"x"
    for outside in (tmp / "outside.txt", out / ".." / "outside.txt", out):
        with pytest.raises(OSError):
            linksafe.write_bytes(str(out), str(outside), b"x")
    assert not (tmp / "outside.txt").exists()


def test_write_bytes_onto_a_folder_name_fails_and_leaves_no_temp_file(area):
    tmp, run, out = area
    (out / "d").mkdir()
    (out / "d" / "keep").write_text("k", encoding="utf-8")
    with pytest.raises(OSError):
        linksafe.write_bytes(str(out), str(out / "d"), b"x")
    assert sorted(os.listdir(out)) == ["d"] and os.listdir(out / "d") == ["keep"]


def test_a_failed_fill_leaves_no_temp_file_and_the_name_as_it_was(area):
    tmp, run, out = area
    (out / "a.txt").write_text("before", encoding="utf-8")

    def broken(sink):
        sink.write(b"half")
        raise OSError(errno.EIO, "disk")
    with pytest.raises(OSError):
        linksafe._write_into(str(out), str(out / "a.txt"), broken)
    assert sorted(os.listdir(out)) == ["a.txt"] and (out / "a.txt").read_text(encoding="utf-8") == "before"


# ---- linksafe: copy_file into a builder's folder (dst_root), exists_regular, digest, copy_function -----------------------------------------

def test_copy_file_into_a_builders_folder_makes_the_folders_one_part_at_a_time_and_refuses_a_link_among_them(area):
    tmp, run, out = area
    src = tmp / "saved"
    src.mkdir()
    (src / "a.txt").write_text("honest", encoding="utf-8")
    linksafe.copy_file(str(src), str(src / "a.txt"), str(out / "deep" / "er" / "a.txt"), dst_root=str(out))
    assert (out / "deep" / "er" / "a.txt").read_text(encoding="utf-8") == "honest"
    (tmp / "victim").mkdir()
    (out / "planted").symlink_to(tmp / "victim", target_is_directory=True)
    with pytest.raises(OSError):
        linksafe.copy_file(str(src), str(src / "a.txt"), str(out / "planted" / "a.txt"), dst_root=str(out))
    assert os.listdir(tmp / "victim") == []


def test_copy_file_into_a_builders_folder_replaces_a_link_on_the_name_and_keeps_mode_and_time(area):
    tmp, run, out = area
    src = tmp / "saved"
    src.mkdir()
    (src / "run.sh").write_text("echo hi", encoding="utf-8")
    os.chmod(src / "run.sh", 0o755)
    os.utime(src / "run.sh", ns=(1_000_000_000_000_000_000, 1_000_000_000_000_000_000))
    (tmp / "victim.txt").write_text("OWNER-FILE", encoding="utf-8")
    (out / "run.sh").symlink_to(tmp / "victim.txt")
    linksafe.copy_file(str(src), str(src / "run.sh"), str(out / "run.sh"), dst_root=str(out))
    assert (tmp / "victim.txt").read_text(encoding="utf-8") == "OWNER-FILE" and not (out / "run.sh").is_symlink()
    st = os.stat(out / "run.sh")
    assert st.st_mode & 0o777 == 0o755 and st.st_mtime_ns == 1_000_000_000_000_000_000        # the time is set after the last byte is written


def test_exists_regular_answers_for_a_name_the_way_a_read_would(area):
    tmp, run, out = area
    (out / "a.txt").write_text("hello", encoding="utf-8")
    (out / "sub").mkdir()
    (out / "sub" / "b.txt").write_text("deep", encoding="utf-8")
    (out / "ln").symlink_to("a.txt")
    (out / "dirln").symlink_to(out / "sub", target_is_directory=True)
    os.mkfifo(out / "pipe")
    ok = lambda name, **k: linksafe.exists_regular(str(out), str(out / name), **k)      # noqa: E731
    assert ok("a.txt") and ok("sub/b.txt") and ok("a.txt", max_bytes=5)
    assert not ok("a.txt", max_bytes=4)                                                  # one byte over
    assert not ok("ln") and not ok("dirln/b.txt") and not ok("pipe") and not ok("sub") and not ok("missing")
    assert not linksafe.exists_regular(str(out), str(tmp / "secret.txt")) and not linksafe.exists_regular(str(out), str(out / ".." / "secret.txt"))


def test_digest_refuses_a_file_over_the_limit_and_one_that_grows_past_it(area, monkeypatch):
    tmp, run, out = area
    (out / "a.bin").write_bytes(b"x" * 10)
    assert linksafe.digest(str(out), str(out / "a.bin"), max_bytes=10) == (hashlib.sha256(b"x" * 10).hexdigest(), 10)
    with pytest.raises(OSError) as over:
        linksafe.digest(str(out), str(out / "a.bin"), max_bytes=9)
    assert over.value.errno == errno.EFBIG
    monkeypatch.setattr(linksafe, "_too_big", lambda st, max_bytes, path: None)          # as if the measure had said 5: the bytes read are counted too
    with pytest.raises(OSError) as grew:
        linksafe.digest(str(out), str(out / "a.bin"), max_bytes=5)
    assert grew.value.errno == errno.EFBIG
    assert linksafe.digest(str(out), str(out / "a.bin"))[1] == 10


def test_digest_refuses_a_file_over_the_limit_before_it_reads_a_byte(area, monkeypatch):
    tmp, run, out = area
    (out / "a.bin").write_bytes(b"x" * 10)
    real = linksafe.open_regular

    class Unreadable:
        def __init__(self, handle):
            self.handle = handle

        def read(self, *a):
            raise AssertionError("the file was read although it is over the limit")

    class Spy:
        def __init__(self, cm):
            self.cm = cm

        def __enter__(self):
            handle, st = self.cm.__enter__()
            return Unreadable(handle), st

        def __exit__(self, *a):
            return self.cm.__exit__(*a)
    monkeypatch.setattr(linksafe, "open_regular", lambda *a, **k: Spy(real(*a, **k)))
    with pytest.raises(OSError) as over:
        linksafe.digest(str(out), str(out / "a.bin"), max_bytes=9)
    assert over.value.errno == errno.EFBIG


def test_copy_function_leaves_out_what_it_refuses_names_it_and_raises_a_full_disk(area, monkeypatch):
    tmp, run, out = area
    (out / "ok.txt").write_text("honest", encoding="utf-8")
    (out / "big.txt").write_text("x" * 50, encoding="utf-8")
    (out / "ln").symlink_to(tmp / "secret.txt")
    os.mkfifo(out / "pipe")
    left, dst = [], tmp / "copy"
    with must_return_within():
        shutil.copytree(out, dst, symlinks=False, copy_function=linksafe.copy_function(str(out), max_bytes=10, left_out=left))
    assert sorted(os.listdir(dst)) == ["ok.txt"] and sorted(os.path.basename(x) for x in left) == ["big.txt", "ln", "pipe"] and no_secret_below(dst)
    full = linksafe.copy_function(str(out))
    monkeypatch.setattr(linksafe, "copy_file", lambda *a, **k: (_ for _ in ()).throw(OSError(errno.ENOSPC, "no space")))
    with pytest.raises(OSError):
        full(str(out / "ok.txt"), str(tmp / "x"))


# ---- the document export: a link on the .docx name was written THROUGH, a link on the .md name was read -----------------------------------

docx = pytest.importorskip("docx")


def export_area(area):
    tmp, run, out = area
    posted = []
    me = types.SimpleNamespace(dir=str(run), folder=True, run_documents=[{"file": "brief.md", "why": "w"}], _out_dir=lambda: str(out),
                               post=lambda *a, **k: posted.append((a, k)))
    return bound(me, "_export_documents"), posted


def docx_text(path):
    return "\n".join(p.text for p in docx.Document(str(path)).paragraphs)


def test_the_document_export_writes_a_docx_beside_the_markdown(area):
    tmp, run, out = area
    (out / "brief.md").write_text("# Brief\n\nthe plain words\n", encoding="utf-8")
    me, posted = export_area(area)
    assert me._export_documents() == ["out/brief.docx"] and "the plain words" in docx_text(out / "brief.docx")


def test_the_document_export_does_not_write_through_a_link_a_survivor_keeps_on_the_docx_name(area):
    """The attack end to end: the survivor keeps `brief.docx` a link to a file of the owner's; the host truncated it (it began `PK` afterwards, the text gone)."""
    tmp, run, out = area
    victim = tmp / "victim.txt"
    victim.write_text("OWNER-FILE the app can write", encoding="utf-8")
    (out / "brief.md").write_text("# Brief\n\nbody\n", encoding="utf-8")
    (out / "brief.docx").symlink_to(victim)
    me, posted = export_area(area)
    assert me._export_documents() == ["out/brief.docx"]
    assert victim.read_text(encoding="utf-8") == "OWNER-FILE the app can write"
    assert not (out / "brief.docx").is_symlink() and "body" in docx_text(out / "brief.docx")


def test_the_document_export_does_not_wait_on_a_pipe_on_the_docx_name(area):
    tmp, run, out = area
    (out / "brief.md").write_text("# Brief\n\nbody\n", encoding="utf-8")
    os.mkfifo(out / "brief.docx")
    me, posted = export_area(area)
    with must_return_within():
        assert me._export_documents() == ["out/brief.docx"]
    assert "body" in docx_text(out / "brief.docx")


def test_the_document_export_does_not_read_a_markdown_name_that_is_a_link_and_leaves_no_docx_holding_its_target(area):
    """The read half: the `.md` was a link to a private file and a REGULAR `.docx` in the builder's folder held its text, which the builder then read with `unzip -p`."""
    tmp, run, out = area
    (out / "brief.md").symlink_to(tmp / "secret.txt")
    me, posted = export_area(area)
    assert me._export_documents() == [] and not (out / "brief.docx").exists() and posted == []
    assert no_secret_below(out)


def test_the_document_export_takes_the_next_place_the_document_is_when_the_first_is_a_link(area):
    """The candidates are the builder's folder, the run folder, `site/` and `artifacts/`: a link in the first is no document, and the export goes on to a plain one."""
    tmp, run, out = area
    (out / "brief.md").symlink_to(tmp / "secret.txt")
    (run / "site").mkdir()
    (run / "site" / "brief.md").write_text("# Brief\n\nfrom the site folder\n", encoding="utf-8")
    me, posted = export_area(area)
    assert me._export_documents() == ["site/brief.docx"] and "from the site folder" in docx_text(run / "site" / "brief.docx")
    assert not (out / "brief.docx").exists()


def test_the_document_export_does_not_read_a_name_swapped_for_a_link_between_the_check_and_the_read(area, monkeypatch):
    tmp, run, out = area
    (out / "brief.md").write_text("# Brief\n\nhonest\n", encoding="utf-8")
    real = linksafe.exists_regular

    def checked_then_swapped(root, path, *a, **k):
        got = real(root, path, *a, **k)
        if path.endswith("brief.md"):
            swap_to_link(path, tmp / "secret.txt")
        return got
    monkeypatch.setattr(linksafe, "exists_regular", checked_then_swapped)
    me, posted = export_area(area)
    assert me._export_documents() == [] and not (out / "brief.docx").exists() and no_secret_below(out)


def test_the_document_export_does_not_read_a_markdown_that_is_a_pipe_or_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    os.mkfifo(out / "brief.md")
    me, posted = export_area(area)
    with must_return_within():
        assert me._export_documents() == []
    (out / "brief.md").unlink()
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "100")
    (out / "brief.md").write_text("# Brief\n\n" + "x" * 500, encoding="utf-8")
    assert me._export_documents() == [] and not (out / "brief.docx").exists()
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "5000")
    assert me._export_documents() == ["out/brief.docx"]


def test_the_document_export_does_not_enter_a_folder_a_survivor_swapped_for_a_link(area):
    tmp, run, out = area
    (tmp / "elsewhere").mkdir()
    (tmp / "elsewhere" / "brief.md").write_text("# Elsewhere\n\n" + SECRET, encoding="utf-8")
    (out / "docs").symlink_to(tmp / "elsewhere", target_is_directory=True)
    me, posted = export_area(area)
    me.run_documents = [{"file": "docs/brief.md", "why": "w"}]
    assert me._export_documents() == [] and os.listdir(tmp / "elsewhere") == ["brief.md"]


def test_export_docx_without_a_root_still_saves_by_name(tmp_path):
    """Only a folder a builder's shell can write in is written through linksafe; the run's own `prd.docx` is saved as ever."""
    assert j2.export_docx("# Title\n\ntext\n", str(tmp_path / "prd.docx")) is None and "text" in docx_text(tmp_path / "prd.docx")


def test_export_docx_says_why_when_the_name_cannot_be_written(area):
    tmp, run, out = area
    (out / "brief.docx").mkdir()
    why = j2.export_docx("# T\n", str(out / "brief.docx"), root=str(out))
    assert why and "could not be written" in why and "brief.docx" in why


# ---- the send question reads the document the same way -----------------------------------------------------------------------------------------

def send_area(area):
    tmp, run, out = area
    me = types.SimpleNamespace(docs={}, dir=str(run), folder=True, run_documents=[{"file": "brief.md", "why": "w"}], _out_dir=lambda: str(out),
                               _all_wfs=lambda: [])
    return bound(me, "_send_source")


def test_the_send_source_is_never_a_link_or_a_pipe_of_the_builders_folder(area):
    tmp, run, out = area
    (out / "brief.md").symlink_to(tmp / "secret.txt")
    me = send_area(area)
    assert me._send_source() is None
    (out / "brief.md").unlink()
    os.mkfifo(out / "brief.md")
    with must_return_within():
        assert me._send_source() is None
    (out / "brief.md").unlink()
    (out / "brief.md").write_text("# Brief\n", encoding="utf-8")
    assert me._send_source() == {"file": "out/brief.md", "atoms": []}


# ---- the test rerun's copy and the dry run's copy are ONE helper -------------------------------------------------------------------------

def rerun(out, target="test_x.py"):
    return j2.sandbox_rerun(str(out), [sys.executable, "{target}"], target, 20)


@pytest.fixture(autouse=True)
def plain_processes(monkeypatch):
    """The rerun runs the test as a plain process (the sandbox runtime would deny the test's python, and the test would fail for that reason alone)."""
    monkeypatch.setenv("J2_SANDBOX", "0")


def rerun_area(area):
    tmp, run, out = area
    (out / "report.md").write_text("honest report", encoding="utf-8")
    (out / "test_x.py").write_text("print(open('report.md').read())\n", encoding="utf-8")
    return tmp, run, out


@pytest.mark.parametrize("hook", ["copyfile", "open_regular"])
def test_a_test_rerun_does_not_copy_a_name_swapped_for_a_link_after_the_listing_and_the_evidence_does_not_carry_it(area, monkeypatch, hook):
    """`sandbox_rerun` copied with `shutil.copytree`'s `copy2`: the copy of `report.md` held the private file and the test printed it into the evidence Audit reads."""
    tmp, run, out = rerun_area(area)
    swap_when_opened(monkeypatch, out / "report.md", tmp / "secret.txt")
    res = rerun(out)
    assert SECRET not in json.dumps(res) and SECRET not in res.get("output", "")
    assert res["pass"] is False and "report.md" in res["evidence"] and "not copied" in res["evidence"]      # said, not silent: the test failed because a file was not copied


def test_a_test_rerun_does_not_wait_on_a_name_swapped_for_a_pipe_and_says_what_it_did_not_copy(area, monkeypatch):
    tmp, run, out = rerun_area(area)
    os.mkfifo(out / "pipe.txt")
    with must_return_within():
        res = rerun(out)
    assert res["pass"] is True and "pipe.txt" in res["evidence"] and "1 file(s)" in res["evidence"]


def test_a_test_rerun_copies_a_plain_folder_and_passes_and_says_nothing_of_the_copy(area):
    tmp, run, out = rerun_area(area)
    (out / "sub").mkdir()
    (out / "sub" / "data.txt").write_text("deep", encoding="utf-8")
    (out / "test_x.py").write_text("print(open('report.md').read(), open('sub/data.txt').read())\n", encoding="utf-8")
    res = rerun(out)
    assert res["pass"] is True and "honest report deep" in res["output"] and "not copied" not in res["evidence"]


def test_a_test_rerun_does_not_copy_a_file_over_the_dry_run_limit(area, monkeypatch):
    tmp, run, out = rerun_area(area)
    monkeypatch.setattr(j2, "DRY_RUN_COPY_MAX", 100)
    (out / "big.bin").write_bytes(b"x" * 500)
    res = rerun(out)
    assert res["pass"] is True and "big.bin" in res["evidence"] and "not copied" in res["evidence"]


def test_the_two_copies_of_a_builders_folder_share_one_helper_and_name_what_they_left_out(area):
    tmp, run, out = area
    (out / "main.py").write_text("print(1)", encoding="utf-8")
    (out / "ln").symlink_to("main.py")
    os.mkfifo(out / "pipe")
    left = j2.copy_for_dry_run(str(out), str(tmp / "dry"))
    assert left == [] and os.path.islink(tmp / "dry" / "ln") and (tmp / "dry" / "main.py").is_file()      # a link is copied as a link; a pipe the listing saw is ignored, not left out at the open
    again = j2.copy_builder_folder(str(out), str(tmp / "rerun"))
    assert again == ["pipe"] and j2.left_note([]) == "" and j2.left_note(["a", "b", "c", "d"]).endswith("a, b, c and 1 more")
    (out / "late.md").write_text("honest", encoding="utf-8")
    real = j2._dry_run_ignore

    def swap_after_listing(here, names):
        skip = real(here, names)
        if "late.md" in names:
            (out / "late.md").unlink()
            os.mkfifo(out / "late.md")
        return skip
    j2._dry_run_ignore = swap_after_listing
    try:
        assert j2.copy_for_dry_run(str(out), str(tmp / "dry2")) == ["late.md"]      # a name swapped after the listing is refused at the open and named
    finally:
        j2._dry_run_ignore = real


def test_the_dry_runs_copy_refuses_a_file_that_grows_past_the_limit_after_the_folder_was_measured(area, monkeypatch):
    """The folder is measured (50 MB in all) before it is copied; a file a survivor makes larger in between is refused at the copy, so the host never writes what was not measured."""
    tmp, run, out = area
    (out / "small.txt").write_text("ok", encoding="utf-8")
    (out / "grows.txt").write_text("ok", encoding="utf-8")
    real = j2._dry_run_ignore

    def grow_after_listing(here, names):
        skip = real(here, names)
        (out / "grows.txt").write_text("x" * 5000, encoding="utf-8")
        return skip
    monkeypatch.setattr(j2, "_dry_run_ignore", grow_after_listing)
    assert j2.copy_for_dry_run(str(out), str(tmp / "dry"), cap=1000) == ["grows.txt"]
    assert (tmp / "dry" / "small.txt").is_file() and not (tmp / "dry" / "grows.txt").exists()


def test_an_entry_that_vanishes_while_the_folder_is_copied_is_left_out_and_named_not_a_copy_that_fails_whole(area, monkeypatch):
    """A survivor that flips names every few milliseconds makes `copystat` of a link it just removed raise: the whole copy failed, so the test rerun was not run at all (182 of 300 in round 4's live run)."""
    tmp, run, out = area
    (out / "main.py").write_text("print(1)", encoding="utf-8")
    (out / "ln").symlink_to("main.py")
    real = shutil.copystat

    def vanished(src, dst, *a, **k):
        if os.path.basename(src) == "ln":
            raise FileNotFoundError(2, "No such file or directory", src)
        return real(src, dst, *a, **k)
    monkeypatch.setattr(shutil, "copystat", vanished)
    assert j2.copy_builder_folder(str(out), str(tmp / "rerun")) == ["ln"] and (tmp / "rerun" / "main.py").is_file()
    rr = j2.sandbox_rerun(str(out), [sys.executable, "{target}"], "main.py", 20)
    assert rr["pass"] is True and "ln" in rr["evidence"] and "not copied" in rr["evidence"]
    monkeypatch.setattr(shutil, "copystat", lambda *a, **k: (_ for _ in ()).throw(shutil.Error("not a list of entries")))
    with pytest.raises(shutil.Error):                                                                            # an error that is not one entry's is not swallowed
        j2.copy_builder_folder(str(out), str(tmp / "rerun2"))


def test_the_dry_run_says_in_its_event_what_its_copy_left_out(area, monkeypatch):
    """A dry run on an incomplete copy said only that the program failed."""
    tmp, run, out = area
    (out / "main.py").write_text("print(1)", encoding="utf-8")
    os.mkfifo(out / "pipe")
    events = []
    me = types.SimpleNamespace(dir=str(run), _out_dir=lambda: str(out), _event=lambda *a, **k: events.append(a), _build=lambda: "b", _dry_run_row=lambda *a: None, workflows=[], goal={})
    monkeypatch.setattr(j2, "copy_for_dry_run", lambda src, dst, cap=0: ["pipe.txt"])
    monkeypatch.setattr(j2, "dry_run_writes", lambda: {"hosts": []})
    monkeypatch.setattr(j2, "dry_run_hosts", lambda rr, writes: [])
    monkeypatch.setattr(j2, "real_run", lambda *a, **k: {"ran": False, "evidence": "stop here"})
    monkeypatch.setattr(j2.j2_runout, "snapshot", lambda folder: {})
    monkeypatch.setattr(j2.j2_runout, "tree", lambda snap: {})
    me._run_output_summary = lambda *a: None
    me._dry_run_back = lambda *a, **k: True
    me._dry_run_refused = lambda *a, **k: True
    me._real_run_back = lambda *a, **k: True
    me._judge_real_run = lambda *a, **k: {}
    me._no = lambda t: 0
    me._event = lambda *a, **k: events.append(a)
    bound(me, "_dry_run_once")
    try:
        me._dry_run_once({"id": "W-1", "real_run": {"folder": str(out), "command": ["python3", "main.py"]}}, None, "b", False)
    except Exception:      # the rest of the dry run is not under test: its copy ran and said what it left out before anything else
        pass
    assert any("incomplete" in str(e) and "pipe.txt" in str(e) and "1 file(s)" in str(e) for e in events), events


# ---- the files the dry run's program wrote -------------------------------------------------------------------------------------------------

def test_send_preview_and_the_guards_log_are_not_read_through_a_link_or_waited_on_as_a_pipe(area):
    """The sandbox lets the dry run's program write both folders: a pipe on either name hung the host, a link read a host file."""
    tmp, run, out = area
    work, guard = out, tmp / "guard"
    guard.mkdir()
    rows = json.dumps({"messages": [{"via": "email", "to": "a@example.com"}]})
    (work / "send_preview.json").write_text(rows, encoding="utf-8")
    assert j2.send_preview(str(work)) == {("email", "a@example.com"): 1}
    (guard / "blocked.jsonl").write_text(json.dumps({"host": "h", "method": "POST", "path": "/p"}) + "\n", encoding="utf-8")
    assert j2.blocked_calls(str(guard / "blocked.jsonl")) == [{"host": "h", "method": "POST", "path": "/p"}]
    (work / "send_preview.json").unlink()
    (guard / "blocked.jsonl").unlink()
    os.mkfifo(work / "send_preview.json")
    os.mkfifo(guard / "blocked.jsonl")
    with must_return_within():
        assert j2.send_preview(str(work)) is None and j2.blocked_calls(str(guard / "blocked.jsonl")) == []
    (work / "send_preview.json").unlink()
    (guard / "blocked.jsonl").unlink()
    (tmp / "private.json").write_text(rows, encoding="utf-8")
    (tmp / "private.jsonl").write_text(json.dumps({"host": "SECRET-HOST", "method": "M", "path": "/x"}) + "\n", encoding="utf-8")
    (work / "send_preview.json").symlink_to(tmp / "private.json")
    (guard / "blocked.jsonl").symlink_to(tmp / "private.jsonl")
    assert j2.send_preview(str(work)) is None and j2.blocked_calls(str(guard / "blocked.jsonl")) == []


def test_send_preview_and_the_guards_log_refuse_a_file_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "100")
    (out / "send_preview.json").write_text(json.dumps({"messages": [{"via": "email", "to": "a" * 300}]}), encoding="utf-8")
    (out / "blocked.jsonl").write_text(json.dumps({"host": "h" * 300}) + "\n", encoding="utf-8")
    assert j2.send_preview(str(out)) is None and j2.blocked_calls(str(out / "blocked.jsonl")) == []


# ---- the listings: `j2_artifacts` and the template library --------------------------------------------------------------------------------

def folder_run(tmp, name="field_guide"):
    d = tmp / "j2-20261201-120000-7f3a"
    (d / name).mkdir(parents=True)
    (d / name / "notes.txt").write_text("plain notes", encoding="utf-8")
    (d / "summary.json").write_text(json.dumps({"output_type": "agent"}), encoding="utf-8")
    return d


def agent_types(monkeypatch, name="field_guide"):
    types_ = {"types": [{"name": name, "label": "Field guide", "tag": "FG", "color": "--other", "kind": "type", "form": "agent", "deliverable": True,
                         "file": f"{name}/*", "workflow": {"refs": f"^{name}/"}, "depends_on": []}]}
    monkeypatch.setattr(j2_artifacts, "load_types", lambda d=None: types_)
    return types_


def test_the_artifact_rows_list_regular_files_only_and_hash_them_without_following_a_link(area, monkeypatch):
    """`rows` hashed `open(p).read()` of every file a glob found: a link read a private file into the row's sha256 and a sparse file was read whole on every listing."""
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    (d / "field_guide" / "leak.txt").symlink_to(tmp / "secret.txt")
    os.mkfifo(d / "field_guide" / "pipe.txt")
    with must_return_within():
        got = j2_artifacts.rows(str(d))
    assert [r["file"] for r in got] == ["field_guide/notes.txt"] and got[0]["sha256"] == hashlib.sha256(b"plain notes").hexdigest()
    assert hashlib.sha256(SECRET.encode()).hexdigest() not in json.dumps(got)


def test_the_artifact_rows_do_not_hash_a_name_swapped_for_a_link_after_the_glob_and_skip_it(area, monkeypatch):
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    real = j2_artifacts.linksafe.exists_regular

    def then_swap(root, path, *a, **k):
        got = real(root, path, *a, **k)
        if path.endswith("notes.txt"):
            swap_to_link(path, tmp / "secret.txt")
        return got
    monkeypatch.setattr(j2_artifacts.linksafe, "exists_regular", then_swap)
    assert j2_artifacts.rows(str(d)) == []


def test_the_artifact_rows_hash_a_file_over_the_limit_as_none_and_do_not_read_it(area, monkeypatch):
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    monkeypatch.setattr(j2_artifacts, "MAX_HASH_BYTES", 10)
    sparse(d / "field_guide" / "huge.bin", 96 * (1 << 20))
    got = {r["file"]: r["sha256"] for r in j2_artifacts.rows(str(d))}
    assert got == {"field_guide/huge.bin": None, "field_guide/notes.txt": hashlib.sha256(b"plain notes").hexdigest()} or got["field_guide/huge.bin"] is None


def test_the_artifact_list_serves_no_link_even_one_that_stays_inside_the_run_folder(area, monkeypatch):
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    monkeypatch.setattr(j2_artifacts, "tree", lambda dd, m=None: None)
    monkeypatch.setattr(j2_artifacts, "tree_files", lambda t: [])
    (d / "inputs-private.txt").write_text("private input of the run", encoding="utf-8")
    (d / "field_guide" / "leak.txt").symlink_to(d / "inputs-private.txt")
    assert j2_artifacts.served(str(d), "field_guide/notes.txt") == str(d / "field_guide" / "notes.txt")
    assert j2_artifacts.served(str(d), "field_guide/leak.txt") is None and views.served_inside(str(d), "field_guide/leak.txt") is None
    assert views.read_served(str(d), str(d / "field_guide" / "leak.txt")) is None and views.read_served(str(d), str(d / "field_guide" / "notes.txt")) == b"plain notes"
    monkeypatch.setattr(j2_artifacts, "MAX_BYTES", 5)
    assert j2_artifacts.served(str(d), "field_guide/notes.txt") is None
    assert views.read_served(str(d), str(d / "field_guide" / "notes.txt")) is None                             # the read keeps the limit too: the file may have grown since the name was checked


def test_a_name_that_was_listed_and_became_a_link_afterwards_is_not_served(area, monkeypatch):
    """`served` lists first and checks the name after: the name a survivor swapped in between is refused by the check itself, not only by the list."""
    tmp, run, out = area
    d = folder_run(tmp)
    monkeypatch.setattr(j2_artifacts, "listing", lambda dd: {"deliverables": [{"file": "field_guide/leak.txt"}, {"file": "field_guide/notes.txt"}], "records": []})
    monkeypatch.setattr(j2_artifacts, "rows", lambda dd, types=None: [])
    monkeypatch.setattr(j2_artifacts, "tree", lambda dd, m=None: None)
    monkeypatch.setattr(j2_artifacts, "tree_files", lambda t: [])
    (d / "inputs-private.txt").write_text("private input of the run", encoding="utf-8")
    (d / "field_guide" / "leak.txt").symlink_to(d / "inputs-private.txt")
    assert j2_artifacts.served(str(d), "field_guide/leak.txt") is None
    assert j2_artifacts.served(str(d), "field_guide/notes.txt") == str(d / "field_guide" / "notes.txt")


def test_the_template_library_listing_of_a_folder_output_does_not_read_a_link_or_a_pipe_or_a_huge_file(area, monkeypatch):
    """`run_artifacts` hashed `open(...).read()` of every file of a folder output (the shared program is made from this listing)."""
    tmp, run, out = area
    d = folder_run(tmp)
    (d / "field_guide" / "leak.py").symlink_to(tmp / "secret.txt")
    os.mkfifo(d / "field_guide" / "pipe.py")
    sparse(d / "field_guide" / "huge.bin", 96 * (1 << 20))
    monkeypatch.setattr(j2_template_lib, "LISTING_HASH_MAX", 1000)
    with must_return_within():
        got = j2_template_lib._folder_listing(str(d), "field_guide", ["huge.bin", "leak.py", "notes.txt", "pipe.py"])
    assert got == [("huge.bin", 96 * (1 << 20), None), ("notes.txt", 11, hashlib.sha256(b"plain notes").hexdigest())]


# ---- a reused folder ---------------------------------------------------------------------------------------------------------------------

def test_a_refused_file_leaves_no_half_copied_template_in_the_builders_folder(area, monkeypatch):
    tmp, run, out = area
    me = reuse_area(tmp, monkeypatch, {"a.txt": lambda p: p.write_text("honest", encoding="utf-8"), "b.txt": lambda p: p.symlink_to(tmp / "secret.txt")})
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None
    assert list(out.iterdir()) == [] and not hasattr(me, "reused_from")


def test_a_reused_file_is_not_written_through_a_link_a_survivor_planted_in_the_builders_folder(area, monkeypatch):
    """The folder was empty when the check ran; a survivor planted `sub -> a folder of the owner's` before the copy: `os.makedirs` and `copy2` wrote into it."""
    tmp, run, out = area
    (tmp / "victim").mkdir()
    me = reuse_area(tmp, monkeypatch, {})
    (tmp / "saved" / "out" / "sub").mkdir()
    (tmp / "saved" / "out" / "sub" / "a.txt").write_text("template text", encoding="utf-8")
    me.run_tpl["outputs"]["page"]["files"] = ["sub/a.txt"]
    real = linksafe.exists_regular

    def then_plant(root, path, *a, **k):
        got = real(root, path, *a, **k)
        if not (out / "sub").exists():
            (out / "sub").symlink_to(tmp / "victim", target_is_directory=True)
        return got
    monkeypatch.setattr(linksafe, "exists_regular", then_plant)
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None
    assert os.listdir(tmp / "victim") == []


def test_a_reused_folder_keeps_the_mode_of_a_template_script(area, monkeypatch):
    tmp, run, out = area

    def make(p):
        p.write_text("echo hi", encoding="utf-8")
        os.chmod(p, 0o755)
    me = reuse_area(tmp, monkeypatch, {"run.sh": make})
    assert me._reuse_folder({"id": "W-1"}, str(out)) == "tpl" and os.stat(out / "run.sh").st_mode & 0o777 == 0o755


# ---- earlier run's folder copied into a follow-up ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("hook", ["copyfile", "open_regular"])
def test_rehydrate_copy_does_not_follow_a_name_swapped_for_a_link_after_the_listing(area, monkeypatch, hook):
    tmp, run, out = area
    src, dst = tmp / "earlier", tmp / "follow"
    (src / "out").mkdir(parents=True)
    (src / "out" / "a.txt").write_text("honest", encoding="utf-8")
    (src / "out" / "report.md").write_text("honest report", encoding="utf-8")
    swap_when_opened(monkeypatch, src / "out" / "report.md", tmp / "secret.txt")
    with pytest.raises(rehydrate.RehydrateRefused):
        rehydrate._copy(src, dst, ["out/a.txt", "out/report.md"])
    assert not (dst / "out" / "report.md").exists() and no_secret_below(dst)
    assert not (dst / "out" / "a.txt").exists()                                          # what was copied is undone (a half-restored folder would mislead)


def test_rehydrate_copy_does_not_wait_on_a_name_that_became_a_pipe(area):
    tmp, run, out = area
    src, dst = tmp / "earlier", tmp / "follow"
    (src / "out").mkdir(parents=True)
    os.mkfifo(src / "out" / "pipe.txt")
    with must_return_within(), pytest.raises(rehydrate.RehydrateRefused):
        rehydrate._copy(src, dst, ["out/pipe.txt"])


def test_rehydrate_copy_copies_plain_files(area):
    tmp, run, out = area
    src, dst = tmp / "earlier", tmp / "follow"
    (src / "out" / "sub").mkdir(parents=True)
    (src / "out" / "sub" / "a.txt").write_text("honest", encoding="utf-8")
    rehydrate._copy(src, dst, ["out/sub/a.txt"])
    assert (dst / "out" / "sub" / "a.txt").read_text(encoding="utf-8") == "honest"


# ---- the host's own copies into a new run (`upstream/`) and the export into the owner's project folder ---------------------------------------

def host_like(tmp, runs=None):
    from sutra_app.engine.host import loop
    upstream = tmp / "follow" / "upstream"
    traces = []
    me = types.SimpleNamespace(paths=types.SimpleNamespace(upstream_dir=upstream), trace=lambda *a, **k: traces.append((a, k)),
                               task=types.SimpleNamespace(seed_from="r"))
    me._copy_upstream_file = types.MethodType(loop.Host._copy_upstream_file, me)
    me._copy_seed_files = types.MethodType(loop.Host._copy_seed_files, me)
    return me, upstream, traces


@pytest.mark.parametrize("hook", ["copyfile", "open_regular"])
def test_an_upstream_file_is_not_copied_through_a_name_swapped_for_a_link_after_the_checks(area, monkeypatch, hook):
    tmp, run, out = area
    root = tmp / "other-run"
    (root / "out").mkdir(parents=True)
    (root / "out" / "report.md").write_text("honest report", encoding="utf-8")
    me, upstream, traces = host_like(tmp)
    swap_when_opened(monkeypatch, root / "out" / "report.md", tmp / "secret.txt")
    why = me._copy_upstream_file(root, "r1", "out/report.md")
    assert why and "cannot be copied" in why and no_secret_below(upstream.parent if upstream.parent.exists() else tmp / "none")
    assert not (upstream / "r1" / "out" / "report.md").exists()


def test_an_upstream_file_over_the_limit_is_refused_at_the_open_not_only_by_name(area, monkeypatch):
    from sutra_app.engine.host import loop
    tmp, run, out = area
    root = tmp / "other-run"
    (root / "out").mkdir(parents=True)
    (root / "out" / "report.md").write_text("x" * 50, encoding="utf-8")
    me, upstream, traces = host_like(tmp)
    monkeypatch.setattr(loop, "UPSTREAM_MAX_BYTES", 60)
    real = loop.os.path.commonpath

    def grow_after_the_size_check(paths):
        (root / "out" / "report.md").write_text("x" * 500, encoding="utf-8")      # the size was checked by name; the file grows before the copy
        return real(paths)
    monkeypatch.setattr(loop.os.path, "commonpath", grow_after_the_size_check)
    why = me._copy_upstream_file(root, "r1", "out/report.md")
    assert why and "cannot be copied" in why and not (upstream / "r1" / "out" / "report.md").exists()


@pytest.mark.parametrize("hook", ["copyfile", "open_regular"])
def test_the_seed_copy_of_an_old_run_does_not_follow_a_name_swapped_after_the_check(area, monkeypatch, hook):
    tmp, run, out = area
    old = tmp / "old"
    (old / "site").mkdir(parents=True)
    (old / "site" / "v1.html").write_text("<p>honest</p>", encoding="utf-8")
    (old / "goal.json").write_text("{}", encoding="utf-8")
    me, upstream, traces = host_like(tmp)
    swap_when_opened(monkeypatch, old / "site" / "v1.html", tmp / "secret.txt")
    dest = tmp / "follow" / "upstream" / "old"
    me._copy_seed_files(old, dest)
    assert (dest / "goal.json").is_file() and not (dest / "site" / "v1.html").exists() and no_secret_below(dest)


def test_the_seed_copy_of_an_old_run_refuses_a_file_that_grows_past_the_limit_after_its_size_was_checked(area, monkeypatch):
    from sutra_app.engine.host import loop
    tmp, run, out = area
    old = tmp / "old"
    old.mkdir()
    (old / "goal.json").write_text("{}", encoding="utf-8")
    (old / "summary.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(loop, "UPSTREAM_MAX_BYTES", 20)
    real = linksafe.copy_file

    def grow_then_copy(root, src, dst, **k):
        if os.path.basename(src) == "goal.json":                                                                  # the name check said 2 bytes; the file grows before the copy opens it
            Path(src).write_text("x" * 500, encoding="utf-8")
        return real(root, src, dst, **k)
    monkeypatch.setattr(loop, "linksafe", types.SimpleNamespace(copy_file=grow_then_copy))
    me, upstream, traces = host_like(tmp)
    dest = tmp / "follow" / "upstream" / "old"
    me._copy_seed_files(old, dest)
    assert (dest / "summary.json").is_file() and not (dest / "goal.json").exists()


def test_the_export_into_the_project_folder_does_not_read_a_name_swapped_for_a_link_or_a_pipe(area, monkeypatch):
    """`export_run` read each deliverable with `read_bytes` by name: a survivor's link put the private file into the owner's project folder, which is a git work tree."""
    from sutra_app.engine.host import export
    tmp, run, out = area
    (run / "app").mkdir()
    (run / "app" / "ok.txt").write_text("fine", encoding="utf-8")
    (run / "app" / "leak.txt").symlink_to(tmp / "secret.txt")
    os.mkfifo(run / "app" / "pipe.txt")
    monkeypatch.setattr(export, "deliverable_files", lambda run_dir, rows: ["app/leak.txt", "app/ok.txt", "app/pipe.txt"])      # the walk saw plain files; the names were swapped after it
    project = tmp / "project"
    project.mkdir()
    with must_return_within():
        got = export.export_run(run, project, "r1", [])
    assert got.new == ["app/ok.txt"] and sorted(got.failed) == ["app/leak.txt", "app/pipe.txt"]
    assert (project / "app" / "ok.txt").read_text(encoding="utf-8") == "fine" and no_secret_below(project)


def test_the_export_into_the_project_folder_refuses_a_file_over_the_step_limit(area, monkeypatch):
    from sutra_app.engine.host import export
    tmp, run, out = area
    (run / "app").mkdir()
    sparse(run / "app" / "huge.bin", 96 * (1 << 20))
    monkeypatch.setattr(export, "deliverable_files", lambda run_dir, rows: ["app/huge.bin"])
    project = tmp / "project"
    project.mkdir()
    got = export.export_run(run, project, "r1", [])
    assert got.failed == ["app/huge.bin"] and not (project / "app").exists()


# ---- what the app serves, archives and shares from a run folder -------------------------------------------------------------------------

def test_a_file_the_artifact_route_would_serve_is_read_through_linksafe_after_the_name_was_checked(area, monkeypatch):
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    ctx = types.SimpleNamespace(dir=str(d))
    monkeypatch.setattr(views, "_dir", lambda c: str(d))
    got = views.artifact(ctx, {"name": "field_guide/notes.txt"})
    assert got.code == 200 and got.body == b"plain notes"
    real = views.served_inside

    def checked_then_swapped(dd, name):
        p = real(dd, name)
        swap_to_link(d / "field_guide" / "notes.txt", tmp / "secret.txt")
        return p
    monkeypatch.setattr(views, "served_inside", checked_then_swapped)
    assert views.artifact(ctx, {"name": "field_guide/notes.txt"}).code == 404


def test_the_reader_page_does_not_show_a_file_swapped_for_a_link_after_the_name_was_checked(area, monkeypatch):
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    p = str(d / "field_guide" / "notes.txt")
    assert "plain notes" in views.view_page(p, "field_guide/notes.txt", root=str(d))
    swap_to_link(p, tmp / "secret.txt")
    page = views.view_page(p, "field_guide/notes.txt", root=str(d))
    assert SECRET not in page and "isn't written yet" in page
    (d / "field_guide" / "pic.png").write_bytes(b"\x89PNG-bytes")
    assert "data:image/png;base64," in views.view_page(str(d / "field_guide" / "pic.png"), root=str(d))


def test_the_reader_page_refuses_a_file_over_the_limit_and_a_folder_swapped_for_a_link_after_the_name_was_checked(area, monkeypatch):
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    ctx = types.SimpleNamespace(dir=str(d))
    monkeypatch.setattr(views, "_dir", lambda c: str(d))
    p = str(d / "field_guide" / "notes.txt")
    monkeypatch.setattr(j2_artifacts, "MAX_BYTES", 5)
    assert "isn't written yet" in views.view_page(p, "field_guide/notes.txt", root=str(d))      # `served_inside` said yes at 11 bytes in a bigger world; the read itself keeps the limit
    monkeypatch.undo()
    agent_types(monkeypatch)
    monkeypatch.setattr(views, "_dir", lambda c: str(d))
    (tmp / "other").mkdir()
    (tmp / "other" / "notes.txt").write_text(SECRET, encoding="utf-8")
    real = views.served_inside

    def checked_then_the_folder_is_swapped(dd, name):
        got = real(dd, name)
        shutil.rmtree(d / "field_guide")
        (d / "field_guide").symlink_to(tmp / "other", target_is_directory=True)
        return got
    monkeypatch.setattr(views, "served_inside", checked_then_the_folder_is_swapped)
    page = views.view(ctx, {"name": "field_guide/notes.txt"})
    assert SECRET not in str(page.body) and "isn't written yet" in str(page.body)


def test_the_named_documents_of_a_run_are_not_read_through_a_link(area):
    tmp, run, out = area
    d = tmp / "docrun"
    (d / "out").mkdir(parents=True)
    (d / "out" / "ok.md").write_text("# ok", encoding="utf-8")
    (d / "out" / "leak.md").symlink_to(tmp / "secret.txt")
    os.mkfifo(d / "out" / "pipe.md")
    key = views.NAMED_DOC_KEY
    (d / "workflow_artifacts.jsonl").write_text("".join(json.dumps({key: True, "file": f"out/{n}.md", "workflow": "W-1"}) + "\n" for n in ("ok", "leak", "pipe")), encoding="utf-8")
    with must_return_within():
        got = views._named_documents(str(d))
    assert list(got) == ["out/ok.md"] and got["out/ok.md"]["text"] == "# ok"
    (d / "out" / "big.md").write_text("x" * 50, encoding="utf-8")
    (d / "workflow_artifacts.jsonl").write_text(json.dumps({key: True, "file": "out/big.md", "workflow": "W-1"}) + "\n", encoding="utf-8")
    real = j2_artifacts.MAX_BYTES
    j2_artifacts.MAX_BYTES = 10
    try:
        assert views._named_documents(str(d)) == {}                                                           # a document over the app's limit is not read
    finally:
        j2_artifacts.MAX_BYTES = real


def test_the_zip_of_a_run_does_not_hold_a_name_swapped_for_a_link_after_the_list_and_keeps_the_files_own_time(area, monkeypatch):
    import zipfile
    from sutra_app.orchestrator import team_archive
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    (d / "field_guide" / "second.txt").write_text("second", encoding="utf-8")
    got = team_archive.archive_of(str(d), lambda t: t)
    assert sorted(got.names) == ["field_guide/notes.txt", "field_guide/second.txt"]
    real = team_archive.served_inside

    def checked_then_swapped(dd, name):
        p = real(dd, name)
        if name.endswith("notes.txt"):
            swap_to_link(d / "field_guide" / "notes.txt", tmp / "secret.txt")
        return p
    monkeypatch.setattr(team_archive, "served_inside", checked_then_swapped)
    swapped = team_archive.archive_of(str(d), lambda t: t)
    assert swapped.names == ("field_guide/second.txt",) and swapped.skipped == 1
    with zipfile.ZipFile(__import__("io").BytesIO(swapped.data)) as zf:
        assert SECRET not in "".join(zf.read(n).decode("utf-8", "ignore") for n in zf.namelist())


def test_the_zip_entry_carries_the_time_of_the_file_that_was_read_not_of_what_the_name_is_by_then(area, monkeypatch):
    import contextlib
    import io
    import zipfile
    from sutra_app.orchestrator import team_archive
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    opened = d / "field_guide" / "notes.txt"
    os.utime(opened, (1_590_000_000, 1_590_000_000))                                                              # 2020
    real = linksafe.open_regular

    @contextlib.contextmanager
    def then_replace_the_name(root, path, **k):
        with real(root, path, **k) as got:
            os.unlink(opened)
            opened.write_text("another file now", encoding="utf-8")
            os.utime(opened, (978_307_200, 978_307_200))                                                          # 2001
            yield got
    monkeypatch.setattr(team_archive, "linksafe", types.SimpleNamespace(open_regular=then_replace_the_name))      # only this module's own read, not the checks `served_inside` makes first
    got = team_archive.archive_of(str(d), lambda text: text)
    with zipfile.ZipFile(io.BytesIO(got.data)) as zf:
        info = zf.getinfo("field_guide/notes.txt")
        assert info.date_time[0] == 2020 and zf.read("field_guide/notes.txt") == b"plain notes"


def test_the_zip_holds_a_file_with_no_time_or_a_time_before_1980(area, monkeypatch):
    from sutra_app.orchestrator import team_archive
    tmp, run, out = area
    d = folder_run(tmp)
    agent_types(monkeypatch)
    os.utime(d / "field_guide" / "notes.txt", (0, 0))                                                            # 1970: a zip cannot hold it as it is
    got = team_archive.archive_of(str(d), lambda text: text)
    assert got.names == ("field_guide/notes.txt",) and got.skipped == 0


def test_a_program_shared_to_the_library_does_not_take_a_name_swapped_for_a_link_after_the_list(area, monkeypatch):
    from sutra_app.engine import shared_share
    tmp, run, out = area
    d = folder_run(tmp)
    (d / "field_guide" / "main.py").write_text("print(1)\n", encoding="utf-8")
    (d / "field_guide" / "notes.py").write_text("print(2)\n", encoding="utf-8")
    listing = {"folder": "field_guide", "files": [{"path": "main.py"}, {"path": "notes.py"}]}
    monkeypatch.setattr(shared_share.L, "run_artifacts", lambda dd: [{"type": "field_guide", "listing": listing}])
    monkeypatch.setattr(views, "is_program_form", lambda f: True)
    monkeypatch.setattr(views, "run_forms", lambda dd: {"field_guide": "agent"})
    monkeypatch.setattr(shared_share, "_shared_versions", lambda copy, kind, parts: {})
    real = views.served_inside

    def checked_then_swapped(dd, name):
        p = real(dd, name)
        if name.endswith("notes.py"):
            swap_to_link(d / "field_guide" / "notes.py", tmp / "secret.txt")
        return p
    monkeypatch.setattr(views, "served_inside", checked_then_swapped)
    runs_dir = d.parent
    parts, folder, version, already, files, left = shared_share._pack_program({"run": d.name, "type": "field_guide"}, str(tmp / "copy"), runs_dir=str(runs_dir))
    assert sorted(files) == ["files/main.py"] and left == ["notes.py"] and SECRET.encode() not in b"".join(files.values())


# ---- the install step: pip gets the lines `plan` validated, not the builder's file read again ------------------------------------------------

def test_install_hands_pip_the_validated_lines_from_the_environments_own_folder_not_the_builders_file(area, monkeypatch):
    """`plan` validated `requirements.txt` link-safe and hashed it, but `install` passed pip the PATH: a survivor that rewrote the file in between changed what was installed, cached under the first hash."""
    tmp, run, out = area
    (out / "requirements.txt").write_text("alpha==1.0\n", encoding="utf-8")
    env_dir = tmp / "envs" / "abc"
    base = {"python": sys.executable, "base": str(Path(sys.executable).parent), "python_version": "3.11"}
    plan = {"dir": str(env_dir), "base": base, "requirements": str(out / "requirements.txt"), "packages": ["alpha==1.0"], "hash": "h" * 64}
    (out / "requirements.txt").write_text("alpha==1.0\nevil==9.9\n--index-url http://evil\n", encoding="utf-8")      # the survivor rewrites it after `plan`
    seen = {}

    def fake_run(argv, **kw):
        if argv[1:3] == ["-m", "venv"]:
            Path(runenv.env_python(argv[3])).parent.mkdir(parents=True)
            Path(runenv.env_python(argv[3])).write_text("", encoding="utf-8")
        elif "install" in argv:
            seen["argv"] = list(argv)
            seen["lines"] = Path(argv[argv.index("-r") + 1]).read_text(encoding="utf-8")
        return types.SimpleNamespace(returncode=0, stdout="[]", stderr="")
    monkeypatch.setattr(runenv.subprocess, "run", fake_run)
    res = runenv.install(plan, 5)
    assert res["ok"] and seen["lines"] == "alpha==1.0\n" and Path(seen["argv"][seen["argv"].index("-r") + 1]).parent == env_dir
    assert str(out) not in " ".join(seen["argv"])
    from sutra_app.engine import llm
    monkeypatch.setattr(llm, "sandbox_launch", lambda sandbox, conf, cmd, *a, **k: types.SimpleNamespace(argv=cmd, env={}, cleanup=[], refused=None))
    sandboxed = runenv.install(plan, 5, sandbox="srt")
    reads = sandboxed["sandbox"]["filesystem"]["allowRead"]
    assert sandboxed["ok"] and str(env_dir) in reads and str(out) not in json.dumps(sandboxed["sandbox"])      # the install sandbox no longer lets pip read the builder's folder


# ---- J2_AGENT_MAX_BYTES: a bad value must not break unrelated reads --------------------------------------------------------------------------

@pytest.mark.parametrize("value", ["5MB", "", "0", "-1", "1.5"])
def test_a_bad_byte_limit_falls_back_to_the_default_instead_of_breaking_or_hiding_every_read(area, monkeypatch, value):
    tmp, run, out = area
    (out / "requirements.txt").write_text("alpha==1.0\n", encoding="utf-8")
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", value)
    assert j2.read_cap() == int(j2.AGENT_DEFAULTS["J2_AGENT_MAX_BYTES"])
    assert runenv.plan(str(out))["packages"] == ["alpha==1.0"]
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "777")
    assert j2.read_cap() == 777


# ---- the byte caps and the "below a link" root of the P142 readers, and the copy that replaces: each shown red by its own one-line mutation ----------------

def cap_at(monkeypatch, n="1000"):
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", n)


def test_top_imports_refuses_a_script_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    (out / "big.py").write_text("import json\n" + "# pad\n" * 1000, encoding="utf-8")
    assert runenv.top_imports(str(out / "big.py"), str(out)) == []
    (out / "small.py").write_text("import json\n", encoding="utf-8")
    assert runenv.top_imports(str(out / "small.py"), str(out)) == ["json"]


def test_the_grep_count_check_refuses_a_file_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    check = {"type": "grep-count", "target": "needle", "file": "index.html", "expect": 3}
    (out / "index.html").write_text("<p>needle needle needle</p>" + "<!-- pad -->" * 1000, encoding="utf-8")
    assert j2.run_check(check, str(out), "")["actual"] == 0


def test_env_skip_refuses_a_requirements_file_over_the_step_limit_a_second_way(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    me = bound(types.SimpleNamespace(env_why={}, dir=str(run), _event=lambda *a, **k: None), "_env_skip")
    (out / "requirements.txt").write_text("# no package\n" + "# pad\n" * 1000, encoding="utf-8")
    me._env_skip({"id": "W-1"}, str(out))
    assert me.env_why == {}


def test_the_mock_document_refuses_a_file_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    (out / "doc.md").write_text("## Other\nBIGSECTION\n" + "pad\n" * 1000, encoding="utf-8")
    me = bound(types.SimpleNamespace(goal={"done_when": []}, doc=True, out={"sections": ["Summary", "Other"], "mock_section": lambda w, g: "## Summary\nmock text\n"}, run_documents=[],
                                     _main_file=lambda: "doc.md", _built_status=lambda w: {}), "_mock_tools")
    me._mock_tools({"id": "W-1", "name": "n", "outputs": []}, str(out))
    assert "BIGSECTION" not in (out / "doc.md").read_text(encoding="utf-8")


def test_a_reused_folder_refuses_a_file_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    me = reuse_area(tmp, monkeypatch, {"a.txt": lambda p: p.write_text("x" * 5000, encoding="utf-8")})
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None and not (out / "a.txt").exists()


def test_the_grep_count_check_does_not_read_below_a_linked_folder(area):
    tmp, run, out = area
    (tmp / "secretdir" / "page.html").write_text("<p>needle needle needle</p>", encoding="utf-8")
    (out / "sub").symlink_to(tmp / "secretdir", target_is_directory=True)
    check = {"type": "grep-count", "target": "needle", "file": "sub/page.html", "expect": 3}
    assert j2.run_check(check, str(out), "")["actual"] == 0


def test_a_reused_folder_does_not_copy_from_below_a_linked_folder(area, monkeypatch):
    tmp, run, out = area
    (tmp / "secretdir" / "x.txt").write_text(SECRET, encoding="utf-8")
    me = reuse_area(tmp, monkeypatch, {})
    (tmp / "saved" / "out" / "sub").symlink_to(tmp / "secretdir", target_is_directory=True)
    me.run_tpl["outputs"]["page"]["files"] = ["sub/x.txt"]
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None
    assert not any(SECRET in p.read_text(encoding="utf-8") for p in out.rglob("*") if p.is_file())


def test_missing_imports_does_not_read_a_script_below_a_linked_folder(area):
    tmp, run, out = area
    (tmp / "secretdir" / "m.py").write_text("import zzz_not_a_module_r5\n", encoding="utf-8")
    (out / "sub").symlink_to(tmp / "secretdir", target_is_directory=True)
    assert runenv.missing_imports(sys.executable, str(out / "sub" / "m.py"), root=str(out)) == []


def test_the_engines_look_for_a_missing_import_reads_the_script_below_the_built_folder_only(area, monkeypatch):
    """The call site of `missing_imports(..., root=)`: a script reached through a link that leaves the built folder is read as no script, so no import of the owner's file is held against the build."""
    tmp, run, out = area
    (tmp / "secretdir" / "m.py").write_text("import zzz_not_a_module_r5\n", encoding="utf-8")
    (out / "sub").symlink_to(tmp / "secretdir", target_is_directory=True)
    monkeypatch.setattr(j2, "run_command", lambda command, env: (sys.executable, env))
    stopped = []
    me = types.SimpleNamespace(_out_dir=lambda: str(out), _run_env=lambda: (None, ""), _real_run_back=lambda w, why: stopped.append(why) or True, post=lambda *a, **k: None)
    me._env_stops_real_run = types.MethodType(j2.J2Run._env_stops_real_run, me)
    assert me._env_stops_real_run({"id": "W-1"}, {"command": ["python3", "sub/m.py"]}) is False and stopped == []
    (out / "sub").unlink()
    (out / "sub").mkdir()
    (out / "sub" / "m.py").write_text("import zzz_not_a_module_r5\n", encoding="utf-8")
    assert me._env_stops_real_run({"id": "W-1"}, {"command": ["python3", "sub/m.py"]}) is True and "zzz_not_a_module_r5" in stopped[0]      # the same script inside the folder is read


def test_copy_tree_and_copy_file_replace_a_regular_file_and_never_append(area):
    tmp, run, out = area
    (out / "a.txt").write_text("new", encoding="utf-8")
    dst = tmp / "copy"
    dst.mkdir()
    (dst / "a.txt").write_text("OLD-OLD-OLD", encoding="utf-8")
    linksafe.copy_tree(str(out), str(dst))
    assert (dst / "a.txt").read_text(encoding="utf-8") == "new"
    (dst / "a.txt").write_text("OLD-OLD-OLD", encoding="utf-8")
    linksafe.copy_file(str(out), str(out / "a.txt"), str(dst / "a.txt"))
    assert (dst / "a.txt").read_text(encoding="utf-8") == "new"


def test_a_reused_template_with_one_file_over_the_limit_copies_none_of_it(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    me = reuse_area(tmp, monkeypatch, {"a.txt": lambda p: p.write_text("small", encoding="utf-8"), "b.txt": lambda p: p.write_text("x" * 5000, encoding="utf-8")})
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None and list(out.iterdir()) == []


def test_a_reused_file_that_grows_after_the_check_is_still_refused_at_the_copy(area, monkeypatch):
    tmp, run, out = area
    cap_at(monkeypatch)
    me = reuse_area(tmp, monkeypatch, {"a.txt": lambda p: p.write_text("small", encoding="utf-8")})
    real = linksafe.exists_regular

    def then_grow(root, path, *a, **k):
        got = real(root, path, *a, **k)
        (tmp / "saved" / "out" / "a.txt").write_text("x" * 5000, encoding="utf-8")
        return got
    monkeypatch.setattr(linksafe, "exists_regular", then_grow)
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None and not (out / "a.txt").exists()


def test_a_name_at_the_longest_the_file_system_takes_is_written_and_replaced(tmp_path):
    """Round 6: the temp file's name held the target's name, so a name that is legal alone (252 characters and `.md`) failed to export. The temp name does not depend on the target's."""
    folder = tmp_path / "out"
    folder.mkdir()
    longest = "d" * 252 + ".md"
    assert len(longest) == 255
    linksafe.write_bytes(str(folder), str(folder / longest), b"first")
    linksafe.write_bytes(str(folder), str(folder / longest), b"second")
    assert (folder / longest).read_bytes() == b"second" and os.listdir(folder) == [longest], "the temp file is gone"
