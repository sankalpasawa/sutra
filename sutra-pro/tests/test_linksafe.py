"""The host's reads of a builder folder never follow a link (D612, review finding 1; patch P139).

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
    with must_return_within(), pytest.raises(OSError):                 # a read that opened the pipe would hang the suite, not fail it (round 3: mutation K04)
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
    with must_return_within():                                         # (round 3: mutation K31, copy_tree opening the pipe)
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


# ---- the host's own reads (P139 in the vendored j2.py) ----------------------------------------------------------------------------------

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


# ---- review round 2: pipes never block a host read, no read loads a file whole (P139 continued, P140) ----------------------------------------

import contextlib
import hashlib
import signal
import tracemalloc

from sutra_app.engine import runout

MIB = 1 << 20


class Blocked(Exception):
    """Not an OSError: the code under test catches those and would carry on (and then block again, with the alarm spent)."""


@contextlib.contextmanager
def must_return_within(seconds=5):
    """A read that blocks on a named pipe would never come back; turn that into a failed test instead of a hung one."""
    def stop(signum, frame):
        raise Blocked(f"blocked for more than {seconds} s (a read opened a named pipe)")
    old = signal.signal(signal.SIGALRM, stop)
    signal.alarm(seconds)
    try:
        yield
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, old)


def peak_of(fn):
    """The most memory (bytes) python allocated while `fn` ran."""
    tracemalloc.start()
    try:
        fn()
        return tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


def sparse(path, size):
    with open(path, "wb") as f:
        f.truncate(size)


def test_the_host_reads_that_p131_left_on_open_do_not_block_on_a_named_pipe(area):
    """The attacker's file is a pipe called `main.py`: `_tree` (and so `build_digest`), `_texts_under` and `runout.snapshot` used to open it and wait for ever, so the step hung until its time limit."""
    tmp, run, out = area
    (out / "a.py").write_text("print('a')", encoding="utf-8")
    os.mkfifo(out / "main.py")
    with must_return_within():
        tree = j2._tree(str(out))
        digest = j2.build_digest(str(out))
        texts = dict(j2._texts_under([str(out)], (".py",)))
        snap = runout.snapshot(str(out))
    assert tree["a.py"] == hashlib.sha256(b"print('a')").hexdigest() and tree["main.py"] == "unreadable"
    assert digest and texts == {"a.py": "print('a')"}
    assert snap["a.py"]["sha256"] == tree["a.py"] and snap["main.py"] == {"size": None, "sha256": "unreadable"}


def test_a_link_that_leaves_the_folder_is_not_followed_by_those_reads_and_one_that_stays_is(area):
    """`_texts_under` followed a link out: whether a marker string is in the target is a one-bit answer. Honest links to a file of the same folder keep working."""
    tmp, run, out = area
    (tmp / "outside.py").write_text("MARKER-IN-A-SECRET", encoding="utf-8")
    (out / "real.py").write_text("MARKER-INSIDE", encoding="utf-8")
    (out / "leak.py").symlink_to(tmp / "outside.py")
    (out / "alias.py").symlink_to("real.py")
    texts = dict(j2._texts_under([str(out)], (".py",)))
    assert texts == {"real.py": "MARKER-INSIDE", "alias.py": "MARKER-INSIDE"}
    tree = j2._tree(str(out))
    assert tree["leak.py"] == "unreadable" and tree["alias.py"] == tree["real.py"] != "unreadable"
    snap = runout.snapshot(str(out))
    assert snap["leak.py"]["sha256"] == "unreadable" and snap["alias.py"]["sha256"] == snap["real.py"]["sha256"]


def test_a_folder_reached_through_a_link_is_read_by_every_host_read_that_follows_inside_links(area):
    """Review round 2 (finding 1): the root is NOT canonical here (macOS `/tmp` and `/var` are links, `J2Run.dir` is `abspath`, never `realpath`). The path was made real but measured against the unresolved
    root, so every file read as unreadable: `_tree` hashed nothing, `build_digest` was the same for two different builds (a dry run no longer bound to its build) and `_texts_under` found no send."""
    tmp, run, out = area
    alias = tmp / "alias"
    alias.symlink_to(out, target_is_directory=True)
    (out / "sub").mkdir()
    (out / "sub" / "main.py").write_text("print('safe')", encoding="utf-8")
    (out / "note.txt").write_text("hello", encoding="utf-8")
    via, real = str(alias), str(out)
    tree = j2._tree(via)
    assert tree == j2._tree(real) and "unreadable" not in tree.values()
    safe = j2.build_digest(via)
    assert safe == j2.build_digest(real)
    (out / "sub" / "main.py").write_text("import smtplib\nsmtplib.SMTP('h').sendmail('a', 'b', 'c')", encoding="utf-8")
    assert j2.build_digest(via) != safe                                       # a changed build is a different build, through the link as through the real path
    assert dict(j2._texts_under([via], (".py",))) == dict(j2._texts_under([real], (".py",))) and "smtplib" in dict(j2._texts_under([via], (".py",)))["sub/main.py"]
    snap = runout.snapshot(via)
    assert snap == runout.snapshot(real) and snap["note.txt"]["size"] == 5
    (out / "leak.py").symlink_to(tmp / "secret.txt")                          # a link that leaves the folder is still refused through the alias
    assert j2._tree(via)["leak.py"] == "unreadable" and "leak.py" not in dict(j2._texts_under([via], (".py",)))
    assert linksafe.digest(via, str(alias / "note.txt"), inside_links=True)[1] == 5


def test_texts_under_still_leaves_out_a_file_over_256_kib(area):
    tmp, run, out = area
    (out / "big.py").write_text("x" * 262145, encoding="utf-8")
    (out / "ok.py").write_text("x" * 262144, encoding="utf-8")
    assert [name for name, _ in j2._texts_under([str(out)], (".py",))] == ["ok.py"]


def test_a_huge_sparse_file_costs_a_few_blocks_of_memory_not_its_size(area):
    """`truncate -s 1G` made a 1 GiB file in a moment and the host read it whole (2 GiB of memory). Hash, partial text and refusal now use one block at most."""
    tmp, run, out = area
    big = out / "big.bin"
    sparse(big, 96 * MIB)
    expected = hashlib.sha256()
    for _ in range(96):
        expected.update(bytes(MIB))
    assert peak_of(lambda: linksafe.digest(str(out), str(big))) < 8 * MIB
    assert linksafe.digest(str(out), str(big)) == (expected.hexdigest(), 96 * MIB)
    assert peak_of(lambda: linksafe.read_text(str(out), str(big), limit=50)) < 8 * MIB
    assert linksafe.read_text(str(out), str(big), limit=50) == "\x00" * 50
    with pytest.raises(OSError) as err:
        linksafe.read_bytes(str(out), str(big), max_bytes=MIB)
    assert err.value.errno == 27                                        # EFBIG
    with pytest.raises(OSError):
        linksafe.read_text(str(out), str(big), max_bytes=MIB)
    assert peak_of(lambda: j2.folder_text(str(out), limit=100)) < 8 * MIB and j2.folder_text(str(out), limit=100) == "\x00" * 100


def test_read_text_with_a_limit_cuts_at_characters_not_bytes_and_a_multibyte_cut_is_not_an_error(area):
    tmp, run, out = area
    (out / "t.txt").write_text("é" * 3_000_000, encoding="utf-8")       # 6 MB of two-byte characters, so a block ends in the middle of one
    got = linksafe.read_text(str(out), str(out / "t.txt"), limit=1_500_001)
    assert got == "é" * 1_500_001
    (out / "bad.txt").write_bytes(b"ok\xff\xfe")
    with pytest.raises(UnicodeDecodeError):
        linksafe.read_text(str(out), str(out / "bad.txt"))             # a text that does not decode is still an error, as open() was
    assert linksafe.read_text(str(out), str(out / "bad.txt"), errors="replace").startswith("ok")


def test_read_bytes_refuses_a_file_that_is_one_byte_over_and_reads_one_that_is_at_the_limit(area):
    tmp, run, out = area
    (out / "at.bin").write_bytes(b"x" * 10)
    (out / "over.bin").write_bytes(b"x" * 11)
    assert linksafe.read_bytes(str(out), str(out / "at.bin"), max_bytes=10) == b"x" * 10
    with pytest.raises(OSError):
        linksafe.read_bytes(str(out), str(out / "over.bin"), max_bytes=10)


def test_copy_tree_leaves_out_a_file_over_the_limit_and_copies_in_blocks(area):
    tmp, run, out = area
    sparse(out / "huge.bin", 40 * MIB)
    (out / "small.txt").write_text("small", encoding="utf-8")
    dst = tmp / "copy"
    left = linksafe.copy_tree(str(out), str(dst), max_bytes=MIB)
    assert left == ["huge.bin"] and sorted(p.name for p in dst.iterdir()) == ["small.txt"]
    (out / "huge.bin").unlink()
    (out / "mid.bin").write_bytes(os.urandom(3 * MIB + 17))
    assert peak_of(lambda: linksafe.copy_tree(str(out), str(tmp / "copy2"), max_bytes=8 * MIB)) < 8 * MIB
    assert (tmp / "copy2" / "mid.bin").read_bytes() == (out / "mid.bin").read_bytes()


def test_copy_tree_does_not_carry_a_setuid_or_sticky_bit(area):
    tmp, run, out = area
    f = out / "tool"
    f.write_text("x", encoding="utf-8")
    os.chmod(f, 0o7755)
    linksafe.copy_tree(str(out), str(tmp / "c"))
    assert os.stat(tmp / "c" / "tool").st_mode & 0o7777 == 0o755


def test_tool_record_does_not_read_a_file_over_the_step_limit_and_still_lists_it(area):
    """The hash of what a call wrote comes before the check of the limits: a 96 MiB sparse file was read whole there. It is listed (with no hash) and the call is faulted for the limit."""
    tmp, run, out = area
    before = j2.file_states(str(run))
    sparse(out / "huge.bin", 96 * MIB)
    (out / "small.txt").write_text("hello", encoding="utf-8")
    me = types.SimpleNamespace(dir=str(run), wrote=set())
    me._tool_record = types.MethodType(j2.J2Run._tool_record, me)
    tools = {"cwd": str(out), "allow": [], "max_files": 100, "max_bytes": 1000}
    box = {}
    assert peak_of(lambda: box.update(rec=me._tool_record(tools, before))) < 8 * MIB
    rec = box["rec"]
    by = {w["path"]: w for w in rec["files_written"]}
    assert by["small.txt"]["sha256"] == hashlib.sha256(b"hello").hexdigest() and by["huge.bin"]["sha256"] is None and by["huge.bin"]["bytes"] == 96 * MIB
    assert rec["over_limits"]


def test_the_text_audit_reads_refuses_a_file_over_the_step_limit(area, monkeypatch):
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "1000")
    tmp, run, out = area
    (out / "index.html").write_text("<p>" + "x" * 5000 + "</p>", encoding="utf-8")
    (out / "other.txt").write_text("visible", encoding="utf-8")
    me = fake_run(run, out)
    me._out_files = lambda: j2.J2Run._out_files(me)
    text = j2.J2Run._out_text(me)
    assert "visible" in text and "x" * 100 not in text and "index.html --- (not text)" in text
    assert [(p, t) for p, _, t in me._out_files()] == [("index.html", False), ("other.txt", True)]


def test_publish_out_does_not_copy_a_file_over_the_step_limit(area, monkeypatch):
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "1000")
    tmp, run, out = area
    (out / "real.css").write_text("body{}", encoding="utf-8")
    sparse(out / "huge.bin", 50 * MIB)
    j2.J2Run._publish_out(fake_run(run, out), "<html>v1</html>")
    assert (run / "site" / "real.css").exists() and not (run / "site" / "huge.bin").exists()


def test_a_file_that_grows_after_it_was_measured_is_still_refused_at_the_limit(area, monkeypatch):
    """The size is read first and the file is read after: a process that is still writing can make it larger in between, so the bytes read are counted too."""
    tmp, run, out = area
    (out / "g.bin").write_bytes(b"x" * 11)
    monkeypatch.setattr(linksafe, "_too_big", lambda st, max_bytes, path: None)          # as if the measure had said 10
    with pytest.raises(OSError) as err:
        linksafe.read_bytes(str(out), str(out / "g.bin"), max_bytes=10)
    assert err.value.errno == 27


# ---- review round 2: the sweep leaves the size to the engine's own measurement; log lines are not forged by a file name ---------------------

def test_an_over_limit_file_survives_the_routers_sweep_and_the_call_is_faulted_for_the_limit(area, monkeypatch):
    """Review round 2 (finding 4): the sweep removed a file over the byte limit before `J2Run._tool_record` measured the folder, so the `limits` fault was never raised and the step lost the file in silence."""
    from sutra_app.connectors import router as router_module
    tmp, run, out = area
    before = j2.file_states(str(run))
    sparse(out / "huge.bin", 5000)
    monkeypatch.setattr(router_module.shell_sweep, "reap", lambda folder, **kw: [])
    router_module.Router._sweep_after_shell(types.SimpleNamespace(confined_shell=True, cwd=str(out), max_bytes=1000))
    assert (out / "huge.bin").exists()
    me = types.SimpleNamespace(dir=str(run), wrote=set(), _event=lambda *a, **k: None, post=lambda *a, **k: None)
    me._tool_record = types.MethodType(j2.J2Run._tool_record, me)
    me._tool_fault = types.MethodType(j2.J2Run._tool_fault, me)
    rec = me._tool_record({"cwd": str(out), "allow": [], "max_files": 100, "max_bytes": 1000}, before)
    assert rec["over_limits"]
    with pytest.raises(j2.BuilderToolFault) as raised:
        me._tool_fault("builder", rec)
    assert raised.value.kind == "limits"


def test_a_file_name_with_a_newline_does_not_forge_a_log_line(area, monkeypatch, caplog):
    from sutra_app.connectors import router as router_module
    tmp, run, out = area
    name = "a\nsecond line"
    monkeypatch.setattr(router_module.shell_sweep, "reap", lambda folder, **kw: [])
    monkeypatch.setattr(router_module.shell_sweep, "sweep", lambda folder, **kw: [name])
    with caplog.at_level("WARNING"):
        got = router_module.Router._sweep_after_shell(types.SimpleNamespace(confined_shell=True, cwd=str(out)))
    assert got == [name]                                                          # the record keeps the name as it is (it is JSON)
    lines = [r.getMessage() for r in caplog.records if "removed from its folder" in r.getMessage()]
    assert len(lines) == 1 and "\n" not in lines[0]


# ---- review round 3 (finding 3, patch P141): the other host readers of a builder's folder -----------------------------------------------------

def bound(me, *names):
    for name in names:
        setattr(me, name, types.MethodType(getattr(j2.J2Run, name), me))
    return me


def test_built_names_does_not_read_through_a_link_or_block_on_a_pipe(area):
    """`_built_names` opened every file of the build: a link to /dev/zero grew the host past 5 GB, a pipe hung it (no test here links to a device: against the old code it would exhaust memory instead of failing). Plain files are still read; the link and the pipe are named and never opened."""
    tmp, run, out = area
    (out / "ok.txt").write_text("honest words", encoding="utf-8")
    (out / "leak.txt").symlink_to(tmp / "secret.txt")
    os.mkfifo(out / "pipe.txt")
    me = bound(types.SimpleNamespace(workflows=[], _out_dir=lambda: str(out)), "_built_names")
    with must_return_within():
        got = me._built_names()
    assert "honest words" in got and "leak.txt" in got and "pipe.txt" in got and SECRET.lower() not in got.lower()


def test_a_passed_output_that_is_a_link_to_another_file_of_the_run_is_not_stored_in_the_shared_library(area, monkeypatch):
    """`_output_passed` only tested that the REAL path is inside the run folder, so a link to the run's own log passed, was hashed and went into the library every team sees. A plain output still does."""
    tmp, run, out = area
    (run / "calls.jsonl").write_text("RUN-LOG-NOT-FOR-THE-LIBRARY", encoding="utf-8")
    (run / "site").mkdir()
    (run / "site" / "report.md").symlink_to(run / "calls.jsonl")
    (run / "site" / "good.md").write_text("a good report", encoding="utf-8")
    lib = tmp / "lib"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(lib))
    me = types.SimpleNamespace(dir=str(run), out={}, folder=False, run_documents=[], output="page", wrote=set(), request="", _event=lambda *a, **k: None)
    bound(me, "_output_passed", "_store_artifact")
    lines = me._output_passed({"id": "W-1", "name": "n", "stage": "s", "certainty": "z", "outputs": ["report.md", "good.md"]})
    assert [x["file"] for x in lines] == ["site/good.md"]
    stored = "".join(p.read_text(encoding="utf-8", errors="ignore") for p in lib.rglob("*") if p.is_file())
    assert "a good report" in stored and "RUN-LOG-NOT-FOR-THE-LIBRARY" not in stored
    assert "RUN-LOG-NOT-FOR-THE-LIBRARY" not in (run / "workflow_artifacts.jsonl").read_text(encoding="utf-8")


def test_the_library_stores_the_bytes_it_was_given_and_not_what_the_path_holds_by_then(tmp_path):
    from sutra_app.engine import artifact_store
    lib = tmp_path / "lib"
    f = tmp_path / "f.md"
    f.write_text("what the path holds now", encoding="utf-8")
    got = artifact_store.store(str(lib), str(f), "p", "p/f.md", {"run": "r"}, data=b"what was read")
    assert got["created"] is True
    assert "what was read" in "".join(p.read_text(encoding="utf-8", errors="ignore") for p in lib.rglob("v1/*.md"))
    assert artifact_store.store(str(lib), str(f), "p", "p/f2.md", {"run": "r"})["created"] is True        # no data: it reads the path, as it always did


def test_the_dry_runs_copy_leaves_out_a_pipe_instead_of_failing_and_keeps_a_link_as_a_link(area):
    """A named pipe made it raise in `shutil.copytree`, so no dry run was made."""
    tmp, run, out = area
    (out / "main.py").write_text("print(1)", encoding="utf-8")
    os.mkfifo(out / "pipe")
    (out / "ln").symlink_to("main.py")
    (out / ".git").mkdir()
    dst = tmp / "copy"
    with must_return_within():
        j2.copy_for_dry_run(str(out), str(dst))
    assert sorted(os.listdir(dst)) == ["ln", "main.py"] and os.path.islink(dst / "ln") and (dst / "main.py").read_text(encoding="utf-8") == "print(1)"


def test_a_real_run_does_not_hash_a_link_that_leaves_the_folder_or_a_pipe(area):
    """`real_run` hashed every file its command names with `open`. The plan's folder is missing here, so nothing is run: the hashes it reports are what is tested."""
    tmp, run, out = area
    (out / "data.csv").write_text("a,b", encoding="utf-8")
    (out / "leak.csv").symlink_to(tmp / "secret.txt")
    os.mkfifo(out / "pipe.csv")
    rr = {"folder": str(tmp / "no-such-folder"), "command": ["python3", "data.csv", "leak.csv", "pipe.csv"]}
    with must_return_within():
        res = j2.real_run(str(out), rr, 5)
    assert res["ran"] is False and res["sha256"] == {"data.csv": hashlib.sha256(b"a,b").hexdigest()}


def test_a_real_run_refuses_when_the_same_name_in_the_plans_folder_is_a_link_out(area):
    tmp, run, out = area
    plan = tmp / "plan"
    plan.mkdir()
    (out / "tool.py").write_text("print(1)", encoding="utf-8")
    (plan / "tool.py").symlink_to(tmp / "secret.txt")
    res = j2.real_run(str(out), {"folder": str(plan), "command": ["python3", "tool.py"]}, 5)
    assert res["ran"] is False and res["evidence"].startswith("not run:") and "different contents" not in res["evidence"] and "tool.py" in res["evidence"]      # the old code followed the link, found other bytes and said "different contents"


def test_a_sandbox_rerun_does_not_wait_on_a_test_file_that_became_a_pipe(area, monkeypatch):
    """The checks before the hash passed; the file was swapped for a pipe in between (simulated by making the file check say yes). The hash refuses it instead of opening it."""
    tmp, run, out = area
    os.mkfifo(out / "test_x.py")
    monkeypatch.setattr(j2.os.path, "isfile", lambda p: True)
    with must_return_within():
        res = j2.sandbox_rerun(str(out), ["python3", "{target}"], "test_x.py", 5)
    assert res["pass"] is False and "could not be read" in res["evidence"]


# ---- review round 4 (findings 1 to 3, patch P142): the last readers that opened a builder's folder by name ---------------------------------------
# Each test plants the link or the pipe the way a survivor of the shell would (after the sweep), or swaps the name between the host's check and its open.

from sutra_app.engine import runenv


def test_plan_does_not_read_a_requirements_file_that_is_a_link_or_a_pipe_and_a_plain_one_still_counts(area, monkeypatch):
    """The host opened `<folder>/requirements.txt` with `open`: a link to a private file came back as `Fix: ...` text for the builder (j2.py `bad_lines(plan(cwd))`), a pipe hung `plan()` for ever."""
    tmp, run, out = area
    monkeypatch.setenv("J2_DATA_DIR", str(tmp / "data"))
    (tmp / "private-req.txt").write_text("PRIVATE-LINE-ONE\n-e /Users/someone/.ssh/PRIVATE-LINE-TWO\n", encoding="utf-8")
    (out / "requirements.txt").symlink_to(tmp / "private-req.txt")
    assert runenv.plan(str(out)) is None and runenv.bad_lines(runenv.plan(str(out))) == ""
    (out / "requirements.txt").unlink()
    os.mkfifo(out / "requirements.txt")
    with must_return_within():
        assert runenv.plan(str(out)) is None
    (out / "requirements.txt").unlink()
    (out / "requirements.txt").write_text("pulsedep>=1\n", encoding="utf-8")                           # a plain file is read as it always was: its bad line goes back to the builder
    assert runenv.bad_lines(runenv.plan(str(out))).endswith("Fix: pulsedep>=1")


def test_plan_refuses_a_requirements_file_over_the_step_limit(area, monkeypatch):
    tmp, run, out = area
    monkeypatch.setenv("J2_DATA_DIR", str(tmp / "data"))
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", "1000")
    (out / "requirements.txt").write_text("pulsedep==1.2.0\n" + "# padding\n" * 100, encoding="utf-8")        # 1,016 bytes
    assert runenv.plan(str(out)) is None
    (out / "requirements.txt").write_text("pulsedep==1.2.0\n", encoding="utf-8")
    assert runenv.plan(str(out))["packages"] == ["pulsedep==1.2.0"]


def test_top_imports_does_not_read_a_script_that_is_a_link_or_a_pipe_or_sits_below_a_link(area):
    tmp, run, out = area
    (tmp / "private.py").write_text("import privatemodule\n", encoding="utf-8")
    (out / "a.py").write_text("import json\nimport os.path\n", encoding="utf-8")
    (out / "ln.py").symlink_to(tmp / "private.py")
    os.mkfifo(out / "pipe.py")
    (out / "gate").symlink_to(tmp, target_is_directory=True)
    assert runenv.top_imports(str(out / "a.py"), str(out)) == ["json", "os"]
    assert runenv.top_imports(str(out / "ln.py"), str(out)) == [] and runenv.top_imports(str(out / "ln.py")) == []
    assert runenv.top_imports(str(out / "gate" / "private.py"), str(out)) == []                      # a link in a folder above the file
    with must_return_within():
        assert runenv.top_imports(str(out / "pipe.py"), str(out)) == [] and runenv.missing_imports("python3", str(out / "pipe.py"), root=str(out)) == []


def test_env_skip_does_not_read_a_requirements_file_that_is_a_link_or_a_pipe(area):
    tmp, run, out = area
    (tmp / "empty-req.txt").write_text("# no package\n", encoding="utf-8")
    me = bound(types.SimpleNamespace(env_why={}, dir=str(run), _event=lambda *a, **k: None), "_env_skip")
    w = {"id": "W-1"}
    (out / "requirements.txt").symlink_to(tmp / "empty-req.txt")
    me._env_skip(w, str(out))
    assert not (run / "receipts.jsonl").exists() and me.env_why == {}                                   # the old code read the target and recorded that it names no package
    (out / "requirements.txt").unlink()
    os.mkfifo(out / "requirements.txt")
    with must_return_within():
        me._env_skip(w, str(out))
    (out / "requirements.txt").unlink()
    (out / "requirements.txt").write_text("# no package\n", encoding="utf-8")
    me._env_skip(w, str(out))
    assert "names no package" in (run / "receipts.jsonl").read_text(encoding="utf-8")                 # a plain file still gets its one receipt


def test_the_grep_count_check_does_not_count_in_a_linked_file_or_wait_on_a_pipe(area):
    """`run_check`'s `site_dir` is the builder's folder in a folder run; the check opened `<folder>/<file>` by name."""
    tmp, run, out = area
    (tmp / "private.html").write_text("<p>needle needle needle</p>", encoding="utf-8")
    check = {"type": "grep-count", "target": "needle", "file": "index.html", "expect": 3}
    (out / "index.html").symlink_to(tmp / "private.html")
    assert j2.run_check(check, str(out), "")["actual"] == 0
    (out / "index.html").unlink()
    os.mkfifo(out / "index.html")
    with must_return_within():
        assert j2.run_check(check, str(out), "")["actual"] == 0
    (out / "index.html").unlink()
    (out / "index.html").write_text("<p>needle needle needle</p>", encoding="utf-8")
    assert j2.run_check(check, str(out), "")["actual"] == 3


def test_the_mock_document_does_not_start_from_a_linked_file(area):
    """Mock mode only (no shell there), but the same shape: the document's sections were read from `<folder>/<main file>` by name. The target is a throw-away file of this test, which the mock then also overwrites."""
    tmp, run, out = area
    (tmp / "private.md").write_text("## Other\nPRIVATE-SECTION-TEXT\n", encoding="utf-8")
    (out / "doc.md").symlink_to(tmp / "private.md")
    me = bound(types.SimpleNamespace(goal={"done_when": []}, doc=True, out={"sections": ["Summary", "Other"], "mock_section": lambda w, g: "## Summary\nmock text\n"}, run_documents=[],
                                     _main_file=lambda: "doc.md", _built_status=lambda w: {}), "_mock_tools")
    me._mock_tools({"id": "W-1", "name": "n", "outputs": []}, str(out))
    assert "PRIVATE-SECTION-TEXT" not in (tmp / "private.md").read_text(encoding="utf-8")


def reuse_area(tmp, monkeypatch, files):
    """A saved run whose output folder holds `files` (name -> a function that makes it), and a run that reuses it."""
    saved = tmp / "saved"
    (saved / "out").mkdir(parents=True, exist_ok=True)
    for name, make in files.items():
        make(saved / "out" / name)
    monkeypatch.setattr(j2, "saved_dir", lambda name, runs_dir=None: str(saved))
    monkeypatch.setattr(j2, "ended_workable", lambda d: True)
    monkeypatch.setattr(j2.j2_template_lib, "get_run_template", lambda i: {})
    monkeypatch.setattr(j2.j2_template_lib, "folder_decision", lambda *a, **k: {})
    me = types.SimpleNamespace(run_tpl={"id": "t", "name": "tpl", "from_run": "j2-20261001-000000", "outputs": {"page": {"folder": "out", "files": list(files)}}}, output="page", dir=str(tmp / "run"),
                               tpl_decisions=[], save=lambda *a: None, post=lambda *a, **k: None, _run_tpl_record=lambda: {}, _event=lambda *a, **k: None)
    return bound(me, "_reuse_folder")


def test_a_reused_folder_does_not_copy_a_linked_file_and_a_plain_one_is_copied(area, monkeypatch):
    tmp, run, out = area
    me = reuse_area(tmp, monkeypatch, {"a.txt": lambda p: p.write_text("honest", encoding="utf-8"), "b.txt": lambda p: p.symlink_to(tmp / "secret.txt")})
    assert me._reuse_folder({"id": "W-1"}, str(out)) is None
    assert not (out / "b.txt").exists() and SECRET not in "".join(p.read_text(encoding="utf-8") for p in out.iterdir() if p.is_file())
    for p in list(out.iterdir()):
        p.unlink()
    (tmp / "saved" / "out" / "b.txt").unlink()
    me = reuse_area(tmp, monkeypatch, {"a.txt": lambda p: p.write_text("honest", encoding="utf-8")})
    with must_return_within():
        assert me._reuse_folder({"id": "W-1"}, str(out)) == "tpl"
    assert (out / "a.txt").read_text(encoding="utf-8") == "honest"


def test_the_main_result_copy_does_not_follow_a_name_swapped_for_a_link_or_a_pipe_after_the_checks(area, monkeypatch):
    """`_copy_main` checks the name (`_inside`, `isfile`) and then opened it by name: a survivor flips the name between the two. The swap is made by hand, right after the check passed."""
    tmp, run, out = area
    (out / "result.txt").write_text("honest", encoding="utf-8")
    (out / "ok.txt").write_text("fine", encoding="utf-8")
    real = runout._inside

    def swap(kind):
        def inside(path, root):
            ok = real(path, root)
            if os.path.basename(path) == "result.txt":
                os.unlink(out / "result.txt")
                (out / "result.txt").symlink_to(tmp / "secret.txt") if kind == "link" else os.mkfifo(out / "result.txt")
            return ok
        return inside
    monkeypatch.setattr(runout, "_inside", swap("link"))
    got = runout._copy_main(str(run), "rr-1", str(out), "result.txt", lambda t: t, 1000)
    assert got == {"path": "result.txt", "exists": False}
    assert not any(SECRET in p.read_text(encoding="utf-8", errors="ignore") for p in run.rglob("*") if p.is_file() and not p.is_symlink())
    (out / "result.txt").unlink()
    (out / "result.txt").write_text("honest", encoding="utf-8")
    monkeypatch.setattr(runout, "_inside", swap("pipe"))
    with must_return_within():
        assert runout._copy_main(str(run), "rr-1", str(out), "result.txt", lambda t: t, 1000) == {"path": "result.txt", "exists": False}
    monkeypatch.setattr(runout, "_inside", real)
    (out / "result.txt").unlink()
    (out / "result.txt").write_text("honest", encoding="utf-8")
    real_digest = linksafe.digest

    def digest_then_swap(root, path, **kw):                 # the swap between the hash and the read of the copy
        got = real_digest(root, path, **kw)
        os.unlink(out / "result.txt")
        (out / "result.txt").symlink_to(tmp / "secret.txt")
        return got
    monkeypatch.setattr(linksafe, "digest", digest_then_swap)
    got = runout._copy_main(str(run), "rr-1", str(out), "result.txt", lambda t: t, 1000)
    assert got["copied"] is False and not any(SECRET in p.read_text(encoding="utf-8", errors="ignore") for p in run.rglob("*") if p.is_file() and not p.is_symlink())
    monkeypatch.setattr(linksafe, "digest", real_digest)
    got = runout._copy_main(str(run), "rr-1", str(out), "ok.txt", lambda t: t, 1000)
    assert got["exists"] and got["copied"] and got["sha256"] == hashlib.sha256(b"fine").hexdigest()


def test_the_dry_runs_copy_does_not_follow_a_name_swapped_for_a_link_after_the_listing(area, monkeypatch):
    """P141 looked at each name with `lstat` and `shutil.copytree` then opened it by name, so a name swapped in between won (a survivor flips names every few milliseconds). The swap is made by hand here, exactly between the two."""
    tmp, run, out = area
    (out / "report.md").write_text("honest report", encoding="utf-8")
    (out / "other.md").write_text("other", encoding="utf-8")
    real = j2._dry_run_ignore

    def swap_after_listing(here, names):
        skip = real(here, names)
        if "report.md" in names:
            os.unlink(out / "report.md")
            (out / "report.md").symlink_to(tmp / "secret.txt")
        return skip
    monkeypatch.setattr(j2, "_dry_run_ignore", swap_after_listing)
    dst = tmp / "copy"
    j2.copy_for_dry_run(str(out), str(dst))
    copied = "".join(p.read_text(encoding="utf-8", errors="ignore") for p in dst.rglob("*") if p.is_file() and not p.is_symlink())
    assert SECRET not in copied and (dst / "other.md").read_text(encoding="utf-8") == "other"


def test_the_dry_runs_copy_does_not_wait_on_a_name_swapped_for_a_pipe_after_the_listing(area, monkeypatch):
    tmp, run, out = area
    (out / "report.md").write_text("honest report", encoding="utf-8")
    real = j2._dry_run_ignore

    def swap_after_listing(here, names):
        skip = real(here, names)
        if "report.md" in names:
            os.unlink(out / "report.md")
            os.mkfifo(out / "report.md")
        return skip
    monkeypatch.setattr(j2, "_dry_run_ignore", swap_after_listing)
    with must_return_within():
        j2.copy_for_dry_run(str(out), str(tmp / "copy"))
    assert not (tmp / "copy" / "report.md").exists()


def test_the_dry_runs_copy_keeps_a_sub_folder_and_does_not_enter_a_folder_swapped_for_a_link(area, monkeypatch):
    tmp, run, out = area
    import shutil
    (out / "sub").mkdir()
    (out / "sub" / "b.txt").write_text("deep", encoding="utf-8")
    (out / "swapme").mkdir()
    (out / "swapme" / "c.txt").write_text("c", encoding="utf-8")
    real = j2._dry_run_ignore

    def swap_after_listing(here, names):
        skip = real(here, names)
        if "swapme" in names:
            shutil.rmtree(out / "swapme")
            (out / "swapme").symlink_to(tmp / "secretdir", target_is_directory=True)
        return skip
    monkeypatch.setattr(j2, "_dry_run_ignore", swap_after_listing)
    dst = tmp / "copy"
    j2.copy_for_dry_run(str(out), str(dst))
    assert (dst / "sub" / "b.txt").read_text(encoding="utf-8") == "deep"
    assert not any(SECRET in p.read_text(encoding="utf-8", errors="ignore") for p in dst.rglob("*") if p.is_file() and not p.is_symlink())


# ---- review round 4 (finding 3): the library receives the bytes that were read, whatever the path holds a moment later -------------------------------------

def test_a_file_swapped_for_a_link_between_the_hosts_read_and_the_library_copy_stores_what_was_read(area, monkeypatch):
    """P141 handed the library the bytes it had read. A mutant that passes only the path (or leaves out `data=`) lets the library read the swapped name again: another project's secret ends up in the library every team sees."""
    tmp, run, out = area
    (run / "site").mkdir()
    good = run / "site" / "good.md"
    good.write_text("a good report", encoding="utf-8")
    lib = tmp / "lib"
    monkeypatch.setenv("J2_LIBRARY_DIR", str(lib))
    me = types.SimpleNamespace(dir=str(run), out={}, folder=False, run_documents=[], output="page", wrote=set(), request="", _event=lambda *a, **k: None)
    bound(me, "_output_passed", "_store_artifact")
    real_store = me._store_artifact

    def swapped_store(line, path, w, *rest, **kw):
        os.unlink(good)
        good.symlink_to(tmp / "secret.txt")                 # the swap, after the host read the file and before the library copies it
        return real_store(line, path, w, *rest, **kw)
    me._store_artifact = swapped_store
    lines = me._output_passed({"id": "W-1", "name": "n", "stage": "s", "certainty": "z", "outputs": ["good.md"]})
    assert [x["file"] for x in lines] == ["site/good.md"]
    stored = "".join(p.read_text(encoding="utf-8", errors="ignore") for p in lib.rglob("*") if p.is_file())
    assert "a good report" in stored and SECRET not in stored


# ---- review round 4 (finding 4): the size caps ------------------------------------------------------------------------------------------------------------

def passed_with_limit(area, monkeypatch, size, limit="1000"):
    tmp, run, out = area
    (run / "site").mkdir(exist_ok=True)
    (run / "site" / "big.md").write_bytes(b"x" * size)
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp / "lib"))
    monkeypatch.setenv("J2_AGENT_MAX_BYTES", limit)
    me = types.SimpleNamespace(dir=str(run), out={}, folder=False, run_documents=[], output="page", wrote=set(), request="", _event=lambda *a, **k: None)
    bound(me, "_output_passed", "_store_artifact")
    return me._output_passed({"id": "W-1", "name": "n", "stage": "s", "certainty": "z", "outputs": ["big.md"]})


def test_a_passed_output_over_the_step_limit_is_not_recorded_and_one_at_the_limit_is(area, monkeypatch):
    """`_output_passed` read a file whole: a shell can leave a sparse file of any size, and the host's memory is the limit."""
    assert passed_with_limit(area, monkeypatch, 5000) == []
    assert passed_with_limit(area, monkeypatch, 1001) == []
    got = passed_with_limit(area, monkeypatch, 1000)
    assert [x["size"] for x in got] == [1000]


def test_built_names_reads_a_file_of_256_kib_and_not_one_byte_more(area):
    tmp, run, out = area
    (out / "fits.txt").write_text("FITSWORD " + "x" * (262144 - 9), encoding="utf-8")
    (out / "toobig.txt").write_text("TOOBIGWORD " + "x" * (262145 - 11), encoding="utf-8")
    assert (out / "fits.txt").stat().st_size == 262144 and (out / "toobig.txt").stat().st_size == 262145
    me = bound(types.SimpleNamespace(workflows=[], _out_dir=lambda: str(out)), "_built_names")
    got = me._built_names().lower()
    assert "fitsword" in got and "toobigword" not in got and "toobig.txt" in got                      # the name of an over-size file is still there: only its text is left unread
