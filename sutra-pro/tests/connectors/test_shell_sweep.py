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
