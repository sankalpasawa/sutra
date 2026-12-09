"""The host's reads of a builder folder never follow a link (D612, review finding 1; patch P131).

The sweep after a builder's shell is one moment. A process the shell left running can plant a link afterwards, so every test here plants the link AFTER the sweep and shows the host still does not read the target.
The fake secret is a file the test makes itself.
"""
from __future__ import annotations

import os
import types

import pytest

from sutra_app import linksafe
from sutra_app.connectors.shell_sweep import sweep
from sutra_app.engine import j2

SECRET = "FAKE-SECRET-DO-NOT-COPY"


@pytest.fixture
def area(tmp_path):
    run = tmp_path / "run"
    out = run / "out"
    out.mkdir(parents=True)
    (tmp_path / "secret.txt").write_text(SECRET, encoding="utf-8")
    (tmp_path / "secretdir").mkdir()
    (tmp_path / "secretdir" / "id").write_text(SECRET, encoding="utf-8")
    return tmp_path, run, out


def plant_after_sweep(tmp, out):
    """A sweep that found nothing, then a link the way a surviving process would make it."""
    assert sweep(str(out)) == []
    (out / "index.html").symlink_to(tmp / "secret.txt")
    (out / "dir").symlink_to(tmp / "secretdir", target_is_directory=True)


def fake_run(run, out, **over):
    """What `J2Run._publish_out`, `_out_text` and `_out_files` read from `self`, for a run whose output is one html page."""
    me = types.SimpleNamespace(doc=False, output="page", sites=[], dir=str(run), out={"entry_file": "index.html", "folder": "out", "output": "page"}, site_tag="")
    me._out_dir = lambda: str(out)
    me._main_file = lambda: "index.html"
    for k, v in over.items():
        setattr(me, k, v)
    return me


# ---- the helper -----------------------------------------------------------------------------------------------------------------------

def test_a_plain_file_is_read_and_a_link_to_it_is_not(area):
    tmp, run, out = area
    (out / "a.txt").write_text("hello", encoding="utf-8")
    (out / "sub").mkdir()
    (out / "sub" / "b.txt").write_text("deep", encoding="utf-8")
    assert linksafe.read_bytes(str(out), str(out / "a.txt")) == b"hello" and linksafe.read_text(str(out), str(out / "sub" / "b.txt")) == "deep"
    (out / "inside").symlink_to("a.txt")                              # even a link that stays inside is not followed
    with pytest.raises(OSError):
        linksafe.read_bytes(str(out), str(out / "inside"))


def test_a_link_in_the_file_or_in_any_folder_above_it_is_refused(area):
    tmp, run, out = area
    plant_after_sweep(tmp, out)
    with pytest.raises(OSError):
        linksafe.read_text(str(out), str(out / "index.html"))
    with pytest.raises(OSError):
        linksafe.read_text(str(out), str(out / "dir" / "id"))         # the link is a folder above the file
    assert SECRET not in "".join(str(x) for x in (out.iterdir()))


def test_a_named_pipe_is_refused_and_does_not_block(area):
    tmp, run, out = area
    os.mkfifo(out / "pipe")
    with pytest.raises(OSError):
        linksafe.read_bytes(str(out), str(out / "pipe"))


def test_a_path_outside_the_folder_is_refused(area):
    tmp, run, out = area
    for outside in (tmp / "secret.txt", out / ".." / ".." / "secret.txt", out):
        with pytest.raises(OSError):
            linksafe.read_bytes(str(out), str(outside))


def test_the_folder_may_itself_be_reached_through_a_link(area):
    tmp, run, out = area
    (out / "a.txt").write_text("x", encoding="utf-8")
    alias = tmp / "alias"
    alias.symlink_to(out, target_is_directory=True)
    assert linksafe.read_text(str(alias), str(alias / "a.txt")) == "x"      # a link in the ROOT is the host's own business (macOS /var is one)


def test_copy_tree_leaves_out_links_pipes_and_skipped_names_and_copies_the_rest(area):
    tmp, run, out = area
    (out / "keep.txt").write_text("keep", encoding="utf-8")
    (out / "sub").mkdir()
    (out / "sub" / "deep.txt").write_text("deep", encoding="utf-8")
    (out / ".claude").mkdir()
    (out / ".claude" / "x").write_text("cli", encoding="utf-8")
    plant_after_sweep(tmp, out)
    os.mkfifo(out / "pipe")
    dst = tmp / "copy"
    left = linksafe.copy_tree(str(out), str(dst), skip=(".claude",))
    assert sorted(left) == [".claude", "dir", "index.html", "pipe"]
    assert sorted(p.relative_to(dst).as_posix() for p in dst.rglob("*")) == ["keep.txt", "sub", "sub/deep.txt"]
    assert not any(SECRET in p.read_text(encoding="utf-8") for p in dst.rglob("*") if p.is_file())


def test_copy_tree_keeps_the_mode_and_time_of_a_file(area):
    tmp, run, out = area
    f = out / "run.sh"
    f.write_text("#!/bin/sh\n", encoding="utf-8")
    os.chmod(f, 0o755)
    os.utime(f, ns=(1_600_000_000_000_000_000, 1_600_000_000_000_000_000))
    linksafe.copy_tree(str(out), str(tmp / "c"))
    got = os.stat(tmp / "c" / "run.sh")
    assert got.st_mode & 0o777 == 0o755 and got.st_mtime_ns == 1_600_000_000_000_000_000


def test_copy_tree_replaces_what_is_there_and_never_writes_through_a_link_in_the_destination(area):
    tmp, run, out = area
    (out / "a.txt").write_text("new", encoding="utf-8")
    dst = tmp / "copy"
    dst.mkdir()
    victim = tmp / "victim.txt"
    victim.write_text("untouched", encoding="utf-8")
    (dst / "a.txt").symlink_to(victim)
    linksafe.copy_tree(str(out), str(dst))
    assert victim.read_text(encoding="utf-8") == "untouched" and (dst / "a.txt").read_text(encoding="utf-8") == "new" and not (dst / "a.txt").is_symlink()


# ---- the host's own reads (P131 in the vendored j2.py) ----------------------------------------------------------------------------------

def test_publish_out_does_not_copy_the_target_of_a_link_planted_after_the_sweep(area):
    """The reviewer's scenario: a daemon re-creates `index.html -> a secret` after the sweep; the host used to copytree it into `<run>/site/`."""
    tmp, run, out = area
    (out / "real.css").write_text("body{}", encoding="utf-8")
    plant_after_sweep(tmp, out)
    me = fake_run(run, out)
    j2.J2Run._publish_out(me, "<html>the model's text</html>")
    site = run / "site"
    assert (site / "real.css").read_text(encoding="utf-8") == "body{}"
    leaked = [p for p in site.rglob("*") if p.is_file() and SECRET in p.read_text(encoding="utf-8", errors="replace")]
    assert leaked == [] and not any(p.is_symlink() for p in site.rglob("*")) and not (site / "dir").exists()
    assert (site / "v1.html").read_text(encoding="utf-8") == "<html>the model's text</html>"        # the host's own copy of the version is written as before


def test_the_text_audit_reads_does_not_include_a_linked_secret(area):
    tmp, run, out = area
    (out / "other.txt").write_text("visible", encoding="utf-8")
    plant_after_sweep(tmp, out)
    me = fake_run(run, out)
    me._out_files = lambda: j2.J2Run._out_files(me)
    text = j2.J2Run._out_text(me)                                      # the main file is a link: read as if there were none, and the folder's files are read instead
    assert SECRET not in text and "visible" in text
    assert [p for p, _, is_text in me._out_files() if p == "index.html"] == ["index.html"]
    assert SECRET not in "".join(block for _, block, _ in me._out_files())


def test_file_states_does_not_list_a_link_or_a_pipe_as_a_file(area):
    tmp, run, out = area
    (out / "a.txt").write_text("x", encoding="utf-8")
    plant_after_sweep(tmp, out)
    os.mkfifo(out / "pipe")
    assert sorted(j2.file_states(str(run))) == [os.path.join("out", "a.txt")]


def test_tool_record_does_not_hash_a_linked_secret(area):
    tmp, run, out = area
    (out / "a.txt").write_text("x", encoding="utf-8")
    before = j2.file_states(str(run))
    plant_after_sweep(tmp, out)
    (out / "b.txt").write_text("y", encoding="utf-8")
    me = types.SimpleNamespace(dir=str(run), wrote=set())
    me._tool_record = types.MethodType(j2.J2Run._tool_record, me)
    tools = {"cwd": str(out), "allow": [], "max_files": 100, "max_bytes": 10_000_000}
    rec = me._tool_record(tools, before)
    assert [w["path"] for w in rec["files_written"]] == ["b.txt"] and rec["folder_files"] == 2 and rec["outside"] == []


def test_folder_text_does_not_read_a_linked_secret(area):
    """The facts check reads every text file of a builder folder (`folder_text`); a link planted after the sweep is not one."""
    tmp, run, out = area
    (out / "a.txt").write_text("plain words", encoding="utf-8")
    plant_after_sweep(tmp, out)
    text = j2.folder_text(str(out))
    assert "plain words" in text and SECRET not in text
