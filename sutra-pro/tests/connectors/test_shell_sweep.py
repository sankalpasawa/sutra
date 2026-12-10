"""What the host removes from a builder's folder after a call that had a shell (D612): links that leave the folder, named pipes, sockets. Nothing else, and nothing outside."""
from __future__ import annotations

import os
import socket
import subprocess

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
    monkeypatch.setattr(os, "unlink", lambda p, **kw: (_ for _ in ()).throw(PermissionError(13, "no")))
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


# ---- fix round 4: a subfolder swapped for a link while the sweep runs ------------------------------------------------------------------------
# Two builders of one wave share the output folder. The sweep after builder A's call runs while builder B's shell is live, and B can swap a subfolder for a link to the owner's folder at any moment. The tests make
# the swap at the exact instant that matters instead of hoping to win a race.

def owners_folder(tmp, *names):
    """A folder that is not the builder's, holding links of its own that point out of the builder's folder: what an unwary sweep removes."""
    owner = tmp / "owner"
    owner.mkdir(exist_ok=True)
    for name in names:
        (owner / name).symlink_to(tmp / "secret.txt")
    return owner


def once(monkeypatch, functions, matches, swap):
    """Run `swap` once, right before the first call of any of `os.<functions>` whose arguments `matches`."""
    fired = []
    for function in functions:
        real = getattr(os, function)

        def hooked(path, *args, __real=real, **kwargs):
            if not fired and matches(path, kwargs):
                fired.append(True)
                swap()
            return __real(path, *args, **kwargs)
        monkeypatch.setattr(os, function, hooked)
    return fired


def test_a_subfolder_swapped_for_a_link_between_the_listing_and_the_removal_costs_the_owner_nothing(area, monkeypatch):
    tmp, folder = area
    owner = owners_folder(tmp, ".zshrc", ".gitconfig")
    sub = folder / "sub"
    sub.mkdir()
    for name in (".zshrc", ".gitconfig"):
        (sub / name).symlink_to(tmp / "secret.txt")

    def swap():
        os.rename(sub, folder / "hold")
        os.symlink(owner, sub)
    fired = once(monkeypatch, ("lstat", "stat"), lambda path, kw: os.path.basename(os.fspath(path)) in (".zshrc", ".gitconfig"), swap)
    got = sweep(str(folder))
    assert fired, "the swap must have happened inside the sweep"
    assert sorted(os.listdir(owner)) == [".gitconfig", ".zshrc"], f"the host removed the owner's own links: {got}"
    assert sorted(got) == [os.path.join("sub", ".gitconfig"), os.path.join("sub", ".zshrc")] and os.listdir(folder / "hold") == []      # the builder's own were still cleared


def test_a_subfolder_swapped_for_a_link_before_the_sweep_goes_into_it_is_not_entered(area, monkeypatch):
    tmp, folder = area
    owner = owners_folder(tmp, ".zshrc")
    sub = folder / "sub"
    sub.mkdir()

    def swap():
        os.rmdir(sub)
        os.symlink(owner, sub)
    fired = once(monkeypatch, ("open", "scandir"), lambda path, kw: os.path.basename(os.fspath(path) if not isinstance(path, int) else "") == "sub", swap)
    sweep(str(folder))
    assert fired and os.listdir(owner) == [".zshrc"]


def test_a_folder_moved_while_the_sweep_stands_in_it_does_not_take_the_sweep_with_it(area, monkeypatch):
    """The way up is checked: the `..` of a folder another builder moved names another place, where a sibling name still to be visited may exist."""
    tmp, folder = area
    sub = folder / "sub"
    for name in ("a", "b"):
        (sub / name).mkdir(parents=True)
        (sub / name / "leak").symlink_to(tmp / "secret.txt")
    outside = tmp / "elsewhere"
    for name in ("a", "b"):
        (outside / name).mkdir(parents=True)
        (outside / name / "theirs").symlink_to(tmp / "secret.txt")
    moved = []
    real_listdir = os.listdir

    def listing(path):
        names = real_listdir(path)
        if isinstance(path, int) and names == ["leak"] and not moved:      # the sweep stands in the first of the two
            here = next(n for n in ("a", "b") if os.stat(sub / n).st_ino == os.fstat(path).st_ino)
            os.rename(sub / here, outside / "taken")
            moved.append(here)
        return names
    monkeypatch.setattr(os, "listdir", listing)
    got = sweep(str(folder))
    monkeypatch.setattr(os, "listdir", real_listdir)
    assert moved
    other = "b" if moved == ["a"] else "a"
    assert os.listdir(outside / "a") == ["theirs"] and os.listdir(outside / "b") == ["theirs"], got
    assert os.listdir(sub / other) == [], "the sibling that stayed is still swept"


def test_the_routers_sweep_of_a_folder_that_became_a_link_at_the_last_moment_touches_nothing_it_names(area, monkeypatch):
    """`itself`: the router looks at the folder's name and then sweeps; a link put there in between must not be resolved."""
    tmp, folder = area
    owner = owners_folder(tmp, ".zshrc")
    os.rmdir(folder)
    os.symlink(owner, folder)
    assert sweep(str(folder), itself=True) == [] and os.listdir(owner) == [".zshrc"]
    assert shell_sweep._builders_own(str(folder), itself=True) != os.path.realpath(owner)


def test_a_very_deep_tree_is_swept_without_running_out_of_handles_or_stack(area):
    tmp, folder = area
    deep = 1500                                      # past Python's default recursion limit and the usual 256 or 1024 open files
    fd = os.open(folder, os.O_RDONLY)
    try:
        for _ in range(deep):
            os.mkdir("d", dir_fd=fd)
            nxt = os.open("d", os.O_RDONLY, dir_fd=fd)
            os.close(fd)
            fd = nxt
        os.symlink(tmp / "secret.txt", "leak", dir_fd=fd)
    finally:
        os.close(fd)
    try:
        got = sweep(str(folder))
        assert got == [os.path.join(*["d"] * deep, "leak")]
    finally:
        subprocess.run(["rm", "-rf", str(folder / "d")], check=True)      # `shutil.rmtree`, which clears the test's folder, recurses and cannot


# ---- fix round 5: what is removed does not depend on the order of a listing ------------------------------------------------------------------

def listed(monkeypatch, order):
    """Every listing of the sweep comes back in the order `order` says (a function of the name), as a file system is free to give it."""
    real = os.listdir
    monkeypatch.setattr(os, "listdir", lambda path=".": sorted(real(path), key=order))
    return real


@pytest.mark.parametrize("first", ["abs.html", "chain"])
def test_a_link_to_a_link_that_leaves_is_removed_whichever_of_the_two_is_listed_first(area, monkeypatch, first):
    """The red CI run: judged one by one, `abs.html` went first and `chain` then named a missing file inside the folder and stayed."""
    tmp, folder = area
    (folder / "abs.html").symlink_to(tmp / "secret.txt")
    (folder / "chain").symlink_to(folder / "abs.html")
    real = listed(monkeypatch, lambda name: name != first)
    got = sweep(str(folder))
    assert sorted(got) == ["abs.html", "chain"] and real(folder) == [] and (tmp / "secret.txt").exists()


@pytest.mark.parametrize("backwards", [False, True])
def test_a_chain_of_links_across_folders_is_judged_while_every_link_of_it_is_still_there(area, monkeypatch, backwards):
    """`sub/via` leads through `a` (in the folder above, which is cleared first) and `three` through `two` through `one`; a link that stays inside through a link that stays inside is kept."""
    tmp, folder = area
    (folder / "sub" / "deeper").mkdir(parents=True)
    (folder / "a").symlink_to(tmp / "secret.txt")
    (folder / "sub" / "via").symlink_to("../a")
    (folder / "sub" / "deeper" / "far").symlink_to("../via")
    (folder / "one").symlink_to(tmp / "secret.txt")
    (folder / "two").symlink_to("one")
    (folder / "three").symlink_to("two")
    (folder / "honest.txt").write_text("h", encoding="utf-8")
    (folder / "sub" / "to-honest").symlink_to("../honest.txt")
    (folder / "sub" / "to-to-honest").symlink_to("to-honest")
    real = os.listdir
    monkeypatch.setattr(os, "listdir", lambda path=".": sorted(real(path), reverse=backwards))
    got = sweep(str(folder))
    assert sorted(got) == sorted(["a", "one", "three", "two", os.path.join("sub", "via"), os.path.join("sub", "deeper", "far")])
    assert sorted(real(folder)) == ["honest.txt", "sub"] and sorted(real(folder / "sub")) == ["deeper", "to-honest", "to-to-honest"] and real(folder / "sub" / "deeper") == []


def test_a_name_that_became_a_file_after_it_was_judged_is_not_removed(area, monkeypatch):
    """The sweep removes a link, a pipe or a socket, never a regular file: a live shell can write one over a name between the look and the removal."""
    tmp, folder = area
    (folder / "l").symlink_to(tmp / "secret.txt")
    (folder / "m").symlink_to(tmp / "secret.txt")
    done_once = []
    real_unlink, real_walk = os.unlink, shell_sweep._walk

    def walk(root, visit):
        real_walk(root, visit)
        if not done_once:                                     # after the first walk (the judging), before the second
            done_once.append(True)
            real_unlink(folder / "l")
            (folder / "l").write_text("honest work", encoding="utf-8")
    monkeypatch.setattr(shell_sweep, "_walk", walk)
    assert sweep(str(folder)) == ["m"] and (folder / "l").read_text(encoding="utf-8") == "honest work"


def test_a_subfolder_swapped_for_a_link_at_the_moment_of_the_removal_costs_the_owner_nothing(area, monkeypatch):
    """The removal is a later walk than the judging: it too names entries of a folder handle, not paths."""
    tmp, folder = area
    owner = owners_folder(tmp, ".zshrc")
    sub = folder / "sub"
    sub.mkdir()
    (sub / ".zshrc").symlink_to(tmp / "secret.txt")

    def swap():
        os.rename(sub, folder / "hold")
        os.symlink(owner, sub)
    fired = once(monkeypatch, ("unlink",), lambda path, kw: os.path.basename(os.fspath(path)) == ".zshrc", swap)
    got = sweep(str(folder))
    assert fired and os.listdir(owner) == [".zshrc"] and os.listdir(folder / "hold") == [] and got == [os.path.join("sub", ".zshrc")]
