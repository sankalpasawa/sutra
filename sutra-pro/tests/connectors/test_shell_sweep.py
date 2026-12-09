"""What the host removes from a builder's folder after a call that had a shell (D612): links that leave the folder, named pipes, sockets. Nothing else, and nothing outside."""
from __future__ import annotations

import os
import socket

import pytest

from sutra_app.connectors.shell_sweep import sweep


@pytest.fixture
def area(tmp_path):
    folder = tmp_path / "run" / "out"
    folder.mkdir(parents=True)
    (tmp_path / "secret.txt").write_text("canary", encoding="utf-8")
    (tmp_path / "secretdir").mkdir()
    return tmp_path, folder


def test_a_link_to_a_file_outside_is_removed_by_every_spelling(area):
    tmp, folder = area
    (folder / "abs.html").symlink_to(tmp / "secret.txt")
    (folder / "rel.html").symlink_to("../../secret.txt")
    (folder / "dir").symlink_to(tmp / "secretdir", target_is_directory=True)
    (folder / "dangling").symlink_to(tmp / "not-there-anywhere")
    (folder / "chain").symlink_to(folder / "abs.html")                   # a link to a link that leaves
    assert sorted(sweep(str(folder))) == ["abs.html", "chain", "dangling", "dir", "rel.html"]
    assert os.listdir(folder) == [] and (tmp / "secret.txt").read_text(encoding="utf-8") == "canary" and (tmp / "secretdir").is_dir()      # the targets are untouched


def test_a_link_that_stays_inside_is_kept_and_so_are_plain_files_and_hard_links(area):
    tmp, folder = area
    (folder / "a.txt").write_text("a", encoding="utf-8")
    (folder / "sub").mkdir()
    (folder / "sub" / "b.txt").write_text("b", encoding="utf-8")
    (folder / "inside").symlink_to("sub/b.txt")
    (folder / "insidedir").symlink_to("sub", target_is_directory=True)
    os.link(folder / "a.txt", folder / "hard.txt")
    assert sweep(str(folder)) == []
    assert sorted(os.listdir(folder)) == ["a.txt", "hard.txt", "inside", "insidedir", "sub"]


def test_a_link_in_a_subfolder_is_found_and_a_link_to_a_folder_is_not_walked_into(area):
    tmp, folder = area
    (folder / "sub").mkdir()
    (folder / "sub" / "evil").symlink_to(tmp / "secret.txt")
    (tmp / "secretdir" / "inner").symlink_to(tmp / "secret.txt")          # a link below a folder that a link points at
    (folder / "gate").symlink_to(tmp / "secretdir", target_is_directory=True)
    assert sorted(sweep(str(folder))) == sorted([os.path.join("sub", "evil"), "gate"])
    assert (tmp / "secretdir" / "inner").is_symlink()                     # never followed: the outside link was not touched


def test_a_named_pipe_and_a_socket_are_removed(area):
    tmp, folder = area
    os.mkfifo(folder / "pipe")
    if len(str(folder / "sock")) >= 100:
        pytest.skip("path too long for a unix socket")
    sock = socket.socket(socket.AF_UNIX)
    try:
        sock.bind(str(folder / "sock"))
        assert sorted(sweep(str(folder))) == ["pipe", "sock"]
    finally:
        sock.close()
    assert os.listdir(folder) == []


def test_a_loop_of_links_inside_the_folder_does_not_hang_or_escape(area):
    tmp, folder = area
    (folder / "a").symlink_to("b")
    (folder / "b").symlink_to("a")
    assert sweep(str(folder)) == []


def test_a_folder_that_is_itself_a_link_is_judged_by_its_real_path(area):
    tmp, folder = area
    other = tmp / "other"
    other.mkdir()
    (other / "x").symlink_to(tmp / "secret.txt")
    alias = tmp / "alias"
    alias.symlink_to(other, target_is_directory=True)
    assert sweep(str(alias)) == ["x"] and (tmp / "secret.txt").exists()


def test_it_never_raises(area, monkeypatch):
    tmp, folder = area
    assert sweep(str(tmp / "no-such-folder")) == [] and sweep("") == []
    (folder / "l").symlink_to(tmp / "secret.txt")
    monkeypatch.setattr(os, "unlink", lambda p: (_ for _ in ()).throw(PermissionError(13, "no")))
    assert sweep(str(folder)) == ["l (kept: 13)"]


# ---- review round 2 ----------------------------------------------------------------------------------------------------------------------

from sutra_app.connectors import shell_sweep


def test_a_link_to_a_sibling_whose_name_starts_with_the_folders_name_is_removed(area):
    """`out2` is not inside `out`: a test of 'inside' that forgets the path separator keeps a link to it."""
    tmp, folder = area
    sibling = folder.parent / "out2"
    sibling.mkdir()
    (sibling / "x").write_text("not yours", encoding="utf-8")
    (folder / "to-file").symlink_to(sibling / "x")
    (folder / "to-dir").symlink_to(sibling, target_is_directory=True)
    assert sorted(sweep(str(folder))) == ["to-dir", "to-file"]


def test_inside_is_the_folder_or_a_path_below_it_and_nothing_that_merely_starts_with_its_name():
    assert shell_sweep._inside("/a/out", "/a/out") and shell_sweep._inside("/a/out/x/y", "/a/out") and shell_sweep._inside("/a/out/x", "/a/out/")
    assert not shell_sweep._inside("/a/out2", "/a/out") and not shell_sweep._inside("/a/out2/x", "/a/out") and not shell_sweep._inside("/a", "/a/out")


def test_a_regular_file_is_never_removed_whatever_its_size(area):
    """Review round 2 (finding 4): the sweep used to remove a file over the step's byte limit before the engine measured the folder, so `BuilderToolFault('limits')` was never raised and the step lost the file in
    silence. The engine's own measurement (and the bounded reads of `linksafe`) deal with size; the sweep only removes what a host read must not follow or block on."""
    tmp, folder = area
    (folder / "sub").mkdir()
    for name, size in (("big", 1001), ("sub/deeper", 5000), ("tiny", 3)):
        with open(folder / name, "wb") as f:
            f.truncate(size)
    (folder / "gone").symlink_to(tmp / "nowhere")
    assert sweep(str(folder)) == ["gone"]
    assert sorted(os.listdir(folder)) == ["big", "sub", "tiny"] and os.listdir(folder / "sub") == ["deeper"]
    with pytest.raises(TypeError):
        sweep(str(folder), 1000)                                                # there is no byte limit to hand to it any more


def test_an_empty_or_relative_folder_is_not_swept_it_would_be_the_hosts_own_current_folder(area, monkeypatch):
    """Found while mutation-testing round 2: `sweep("")` took the process's current folder for the builder's (`realpath("")`), and a mutated sweep emptied a checkout. `reap` already refuses both."""
    tmp, folder = area
    elsewhere = tmp / "host-cwd"
    elsewhere.mkdir()
    (elsewhere / "leaves").symlink_to(tmp)
    os.mkfifo(elsewhere / "pipe")
    monkeypatch.chdir(elsewhere)
    assert sweep("") == [] and sweep(".") == [] and sweep("host-cwd") == []
    assert sorted(os.listdir(elsewhere)) == ["leaves", "pipe"]


def test_a_link_is_judged_by_its_target_not_by_its_size_and_a_big_link_target_is_never_touched(area):
    tmp, folder = area
    with open(tmp / "big-outside", "wb") as f:
        f.truncate(5000)
    (folder / "l").symlink_to(tmp / "big-outside")
    assert sweep(str(folder)) == ["l"] and (tmp / "big-outside").stat().st_size == 5000


def test_a_link_the_sweep_cannot_remove_is_never_walked_into_so_another_folders_pipe_and_link_survive(area):
    """Review round 4: `os.walk(followlinks=True)` would descend into `ro/gate` (a link to another project's folder) when the sweep could not remove it (the sub-folder is read-only), and then remove that other folder's own
    pipe and outside link. The link is reported as kept and the other folder is left exactly as it was."""
    if os.geteuid() == 0:
        pytest.skip("root can remove a name in a read-only folder")
    tmp, folder = area
    other = tmp / "other-project"
    other.mkdir()
    os.mkfifo(other / "their-pipe")
    (other / "their-link").symlink_to(tmp / "secret.txt")
    ro = folder / "ro"
    ro.mkdir()
    (ro / "gate").symlink_to(other, target_is_directory=True)
    os.chmod(ro, 0o500)
    try:
        got = sweep(str(folder))
    finally:
        os.chmod(ro, 0o700)
    assert len(got) == 1 and got[0].startswith(os.path.join("ro", "gate") + " (kept:")
    assert sorted(os.listdir(other)) == ["their-link", "their-pipe"] and (other / "their-link").is_symlink()


def test_a_folder_that_is_itself_reached_through_a_link_is_swept_inside(area):
    tmp, folder = area
    os.mkfifo(folder / "pipe")
    (folder / "leak").symlink_to(tmp / "secret.txt")
    (folder / "a.txt").write_text("a", encoding="utf-8")
    (folder / "honest").symlink_to("a.txt")                                       # a link that stays inside the real folder is kept, whichever way the folder was named
    (tmp / "alias").symlink_to(folder, target_is_directory=True)
    assert sorted(sweep(str(tmp / "alias"))) == ["leak", "pipe"] and sorted(os.listdir(folder)) == ["a.txt", "honest"]
