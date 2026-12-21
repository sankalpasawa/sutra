"""The vendoring check (D588): `scripts/vendor_j2.py --check` says a vendored engine is clean when it is, and when it is not, which files and lines
differ and which patch they belong to. The workflow `sutra-pro-vendor-check` runs `--from-git --check` on every push; its shape is pinned in
tests/release/test_workflows_yaml.py.

Three layers. (1) A miniature source and tree, to prove each rule of the check on its own: a clean tree, a hand edit inside a patch and outside every
patch, a missing and a stray file, the overlay edits (`Over`: a later patch laid over what an earlier one wrote), and Sutra's own files held to a hash.
(2) The real script's tables: every patch of VENDORED.md has its Edit and its PATCH_NOTES row, and the pinned own files are the second table of
VENDORED.md. (3) The real tree against the real pin, from this clone's own history (skipped in a shallow checkout, where the workflow is the check):
clean as it is, and, on a copy, exactly one hand edit is named and its revert is clean."""
import hashlib
import importlib.util
import re
import shutil
import subprocess
from pathlib import Path

import pytest

pytestmark = pytest.mark.writes_undeclared_keys      # D622: these tests extract the pinned J2 tree, whose own run folders hold the prototype's keys (not this engine's writing)

REPO = Path(__file__).resolve().parents[2]
ENGINE = REPO / "sutra_app" / "engine"
MD = ENGINE / "VENDORED.md"
PIN = "ee659fb54aec75bf7f5139516791aee20a0474fa"
J2_DEST = "sutra_app/engine/j2.py"
MINI = "".join(f"line {n}\n" for n in range(1, 21))        # the miniature j2.py: "line 1" .. "line 20"


def vendor_module():
    spec = importlib.util.spec_from_file_location("vendor_j2_check_under_test", REPO / "scripts" / "vendor_j2.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def have_history() -> bool:
    done = subprocess.run(["git", "-C", str(REPO), "cat-file", "-e", f"{PIN}^{{commit}}"], capture_output=True)
    return done.returncode == 0


needs_history = pytest.mark.skipif(not have_history(), reason=f"this clone has no history for the pinned commit {PIN[:8]} (a shallow checkout)")


def mini(monkeypatch, tmp_path, edits=(), own=None, j2=MINI):
    """(module, source folder, written tree folder): the script over a miniature J2 (one code module, one role file, one artifacts file, the
    seed index), with `edits` and `own` in place of the real tables, and the tree it derives written into the third folder."""
    module = vendor_module()
    src = tmp_path / "source"
    for rel, text in (("j2.py", j2), ("agents/j2/identity.md", "role\n"), ("artifacts/real_run.md", "run\n"), ("library/index.json", "{}\n")):
        (src / rel).parent.mkdir(parents=True, exist_ok=True)
        (src / rel).write_text(text, encoding="utf-8")
    for name, value in (("CODE", ("j2.py",)), ("P1_COUNTS", {}), ("ROLE_FILES", ("identity.md",)), ("REF_TOP", ()), ("REF_DOCS", ()),
                        ("REF_TREES", ()), ("EDITS", tuple(edits)), ("OWN_FILES", dict(own or {})), ("scrub_seed_index", lambda text: (text, [])),
                        ("TREES", (("artifacts", "sutra_app/engine/artifacts", ()),))):
        monkeypatch.setattr(module, name, value)
    dest = tmp_path / "tree"
    files, _, ranges = module.build(module.Source(src, PIN))
    module.write(files, dest)
    return module, src, dest, files, ranges


def problems_of(module, files, dest, ranges):
    return module.compare(files, dest, ranges)


# ---- (1) the rules of the check, on a miniature tree --------------------------------------------------------------

# mutation: make compare() report a difference where the bytes are equal, or none where they differ -> this test goes red
def test_a_tree_the_script_wrote_checks_clean(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, [module_edit("P46", "line 5\n", "line 5\nadded a\nadded b\n")])
    assert problems_of(module, files, dest, ranges) == []
    assert (dest / J2_DEST).read_text(encoding="utf-8").splitlines()[4:8] == ["line 5", "added a", "added b", "line 6"]


def module_edit(patch, old, new, file="j2.py"):
    return vendor_module().Edit(patch, file, old, new)


# mutation: make patches_at() return [] (or describe_difference() leave the patch out of its line) -> this test goes red
def test_a_hand_edit_inside_a_patch_is_reported_with_its_file_its_line_and_its_patch(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, [module_edit("P46", "line 5\n", "line 5\nadded a\nadded b\n")])
    target = dest / J2_DEST
    target.write_text(target.read_text(encoding="utf-8").replace("added b", "ADDED b"), encoding="utf-8")
    assert problems_of(module, files, dest, ranges) == [
        "differs: sutra_app/engine/j2.py (1 region(s))\n    line 7 (inside P46): expected 'added b', found 'ADDED b'"]


# mutation: make describe_difference() name a patch for every line (or none) -> this test goes red
def test_a_hand_edit_outside_every_patch_says_so_and_names_no_patch(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, [module_edit("P46", "line 5\n", "line 5\nadded a\nadded b\n")])
    target = dest / J2_DEST
    target.write_text(target.read_text(encoding="utf-8").replace("line 15\n", "line 15, changed by hand\n"), encoding="utf-8")
    # J2's line 15 is line 17 of the derived file (two lines were added above it): the report numbers the lines of the DERIVED file
    assert problems_of(module, files, dest, ranges) == [
        "differs: sutra_app/engine/j2.py (1 region(s))\n    line 17 (outside every patch): expected 'line 15', found 'line 15, changed by hand'"]


# mutation: report an added line as a replaced one (or drop "after line") -> this test goes red
def test_an_added_and_a_removed_line_are_told_apart_and_each_region_is_counted(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path)
    target = dest / J2_DEST
    target.write_text(target.read_text(encoding="utf-8").replace("line 3\n", "line 3\nsneaked in\n").replace("line 12\n", ""), encoding="utf-8")
    assert problems_of(module, files, dest, ranges) == [
        "differs: sutra_app/engine/j2.py (2 region(s))\n"
        "    after line 3 (outside every patch): expected nothing, found 'sneaked in'\n"
        "    line 12 (outside every patch): expected 'line 12', found nothing"]


# mutation: drop the `missing:` or the `not in the J2 snapshot:` branch of compare() -> this test goes red
def test_a_missing_file_and_a_stray_one_are_named(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path)
    (dest / "sutra_app/engine/agents/j2/identity.md").unlink()
    (dest / "sutra_app/engine/conditions").mkdir(parents=True)
    (dest / "sutra_app/engine/conditions/stray.json").write_text("{}\n", encoding="utf-8")
    assert problems_of(module, files, dest, ranges) == [
        "missing: sutra_app/engine/agents/j2/identity.md",
        "not in the J2 snapshot: sutra_app/engine/conditions/stray.json (a stray file; one of Sutra's own belongs in OWN_FILES)"]


# mutation: make describe_difference() always say the regions are many (or stop trimming the common head and tail) -> this test goes red
def test_a_long_file_with_one_hand_edit_is_found_by_its_line_not_as_one_big_region(monkeypatch, tmp_path):
    big = "".join(f"row {n}\n" for n in range(1, 40001))
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, j2=big)
    target = dest / J2_DEST
    target.write_text(target.read_text(encoding="utf-8").replace("row 31337\n", "row 31337 by hand\n"), encoding="utf-8")
    assert problems_of(module, files, dest, ranges) == [
        "differs: sutra_app/engine/j2.py (1 region(s))\n    line 31337 (outside every patch): expected 'row 31337', found 'row 31337 by hand'"]


# mutation: make main() return 0 on a problem, or print the hint after the summary line -> this test goes red
def test_check_exit_codes_and_the_summary_is_always_the_last_line(monkeypatch, tmp_path, capsys):
    module, src, dest, files, ranges = mini(monkeypatch, tmp_path)
    args = ["--source", str(src), "--commit", PIN, "--check", "--dest", str(dest)]
    assert module.main(args) == 0
    assert capsys.readouterr().out == f"vendor_j2 --check: {len(files)} files, ok\n"
    (dest / J2_DEST).write_text("by hand\n", encoding="utf-8")
    assert module.main(args) == 1
    lines = capsys.readouterr().out.splitlines()
    assert lines[0].startswith("differs: sutra_app/engine/j2.py")
    assert lines[-2] == module.CHECK_HINT and lines[-1] == f"vendor_j2 --check: {len(files)} files, 1 problem(s)"
    assert "\n" not in module.CHECK_HINT      # the workflow's job summary shows the last line only


# mutation: let main() run without a source, or --from-git together with a missing history exit 0 -> this test goes red
def test_without_a_source_or_with_a_commit_that_is_not_there_the_script_stops(monkeypatch, capsys, tmp_path):
    module = vendor_module()
    monkeypatch.delenv(module.J2_ENV, raising=False)
    with pytest.raises(SystemExit) as stop:
        module.main(["--check"])
    assert stop.value.code == 2
    capsys.readouterr()
    if have_history():
        assert module.main(["--from-git", "--commit", "0" * 40, "--check", "--dest", str(tmp_path)]) == 2
        assert capsys.readouterr().err.startswith("vendor_j2: git rev-parse --verify")


# ---- overlay edits (Over) ---------------------------------------------------------------------------------------------

def over(patch, old, new, file="j2.py"):
    return vendor_module().Over(patch, file, old, new)


# mutation: apply the overlays with the plain edits (one loop), so a plain edit's `new` is checked after an overlay changed it -> this test goes red
def test_an_overlay_may_change_what_a_plain_edit_wrote_where_a_second_plain_edit_may_not(monkeypatch, tmp_path):
    first = module_edit("P46", "line 5\n", "line 5\nadded a\nadded b\n")
    module = vendor_module()
    two_plain = (first, module.Edit("P80", "j2.py", "added b\n", "added B\n"))
    text = MINI
    with pytest.raises(module.VendorError, match="after all edits P46 appears 0 time"):
        module.apply_edits(text, two_plain, name="j2.py")
    result, ranges = module.apply_edits(text, (first, over("P80", "added b\n", "added B\n")), name="j2.py")
    assert result.splitlines()[4:8] == ["line 5", "added a", "added B", "line 6"]
    assert ranges == {"P46": [(5, 7)], "P80": [(7, 7)]}      # the plain patch's range is kept, the overlay's is the one line it changed


# mutation: sort the overlays before the plain edits (or apply them in the order of the list) -> this test goes red
def test_overlays_come_after_the_plain_edits_whatever_the_order_of_the_list(monkeypatch, tmp_path):
    module = vendor_module()
    first = module_edit("P46", "line 5\n", "line 5\nadded a\nadded b\n")
    layered = over("P80", "added b\n", "added B\n")
    a, _ = module.apply_edits(MINI, (first, layered), name="j2.py")
    b, _ = module.apply_edits(MINI, (layered, first), name="j2.py")
    assert a == b and "added B" in a


# mutation: let an overlay's anchor be found twice (count != 1) or not at all without stopping -> this test goes red
def test_an_overlay_anchor_must_be_there_exactly_once():
    module = vendor_module()
    twice = "x\nx\n"
    with pytest.raises(module.VendorError, match="overlay P80 expects its anchor once, found 2"):
        module.apply_edits(twice, (over("P80", "x\n", "y\n", "f"),), name="f")
    with pytest.raises(module.VendorError, match="overlay P80 expects its anchor once, found 0"):
        module.apply_edits(twice, (over("P80", "z\n", "y\n", "f"),), name="f")


# mutation: drop the final check of the overlays -> this test goes red
def test_an_overlay_split_by_a_later_overlay_stops_the_run():
    module = vendor_module()
    text = "a\nb\nc\n"
    with pytest.raises(module.VendorError, match="after all edits overlay P80 appears 0 time"):
        module.apply_edits(text, (over("P80", "a\nb\n", "a\nb\nb2\n", "f"), over("P87", "b\n", "B\n", "f")), name="f")


# mutation: leave the ranges of the earlier patches where they were (or shift the ones above the overlay) -> this test goes red
def test_a_patchs_line_ranges_move_with_every_overlay_laid_over_the_text():
    module = vendor_module()
    plain = (module.Edit("P5", "f", "c\n", "c\nc2\nc3\n"),        # a b c c2 c3 d e f g h: P5 is lines 3-5
             module.Edit("P7", "f", "g\n", "g\ng2\n"))             # ... g g2 h: lines 9-10 (g was line 7 before the first edit added two lines)
    text = "".join(f"{x}\n" for x in "abcdefgh")
    _, ranges = module.apply_edits(text, plain, name="f")
    assert ranges == {"P5": [(3, 5)], "P7": [(9, 10)]}
    # two lines inserted above both (after a): both move down by two
    _, ranges = module.apply_edits(text, plain + (over("P80", "a\n", "a\nn1\nn2\n", "f"),), name="f")
    assert ranges == {"P5": [(5, 7)], "P7": [(11, 12)], "P80": [(2, 3)]}
    # one line inserted inside P5's lines (after c2): P5 grows by one, P7 moves by one
    _, ranges = module.apply_edits(text, plain + (over("P80", "c2\n", "c2\nn1\n", "f"),), name="f")
    assert ranges == {"P5": [(3, 6)], "P7": [(10, 11)], "P80": [(5, 5)]}
    # one line inserted below both: neither moves
    _, ranges = module.apply_edits(text, plain + (over("P80", "h\n", "h\nn1\n", "f"),), name="f")
    assert ranges == {"P5": [(3, 5)], "P7": [(9, 10)], "P80": [(12, 12)]}
    # a line of P7's own replaced: P7 keeps its extent and the overlay is that line
    _, ranges = module.apply_edits(text, plain + (over("P80", "g2\n", "G2\n", "f"),), name="f")
    assert ranges == {"P5": [(3, 5)], "P7": [(9, 10)], "P80": [(10, 10)]}


# mutation: leave the ranges of the patches inside deleted lines where they were (D591: no drop, no trim) -> this test goes red
def test_an_overlay_that_deletes_lines_takes_with_it_the_patches_wholly_inside_them_and_trims_the_one_cut_in_two():
    module = vendor_module()
    plain = (module.Edit("P5", "f", "c\n", "c\nc2\nc3\n"),        # a b c c2 c3 d e f g h: P5 is lines 3-5
             module.Edit("P7", "f", "g\n", "g\ng2\n"))             # ... g g2 h: lines 9-10
    text = "".join(f"{x}\n" for x in "abcdefgh")
    # c2 and c3 deleted (the lines 4 and 5 of the text above it): P5 keeps its first line only, P7 moves up by two
    result, ranges = module.apply_edits(text, plain + (over("P80", "c\nc2\nc3\nd\n", "c\nd\n", "f"),), name="f")
    assert result == "a\nb\nc\nd\ne\nf\ng\ng2\nh\n"
    assert ranges == {"P5": [(3, 3)], "P7": [(7, 8)], "P80": [(4, 4)]}
    # g and g2 deleted whole: P7 has no line left, so it is not a patch of the file any more, and P5 is untouched
    result, ranges = module.apply_edits(text, plain + (over("P80", "f\ng\ng2\nh\n", "f\nh\n", "f"),), name="f")
    assert result == "a\nb\nc\nc2\nc3\nd\ne\nf\nh\n"
    assert ranges == {"P5": [(3, 5)], "P80": [(9, 9)]}


# ---- Sutra's own files, held to a hash -----------------------------------------------------------------------------------

OWN = "sutra_app/engine/conditions/mine.json"
OWN_BYTES = b'{"mine": true}\n'
CHANGED_BYTES = b'{"mine": false}\n'


# mutation: make compare() skip a Pinned entry (or compare it with the bytes of a derived file) -> this test goes red
def test_an_own_file_is_clean_with_its_hash_and_names_both_hashes_without_it(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, own={OWN: sha(OWN_BYTES)})
    assert problems_of(module, files, dest, ranges) == [f"missing: {OWN}"]      # write() never makes it
    (dest / OWN).parent.mkdir(parents=True, exist_ok=True)
    (dest / OWN).write_bytes(OWN_BYTES)
    assert problems_of(module, files, dest, ranges) == []
    (dest / OWN).write_bytes(CHANGED_BYTES)
    assert problems_of(module, files, dest, ranges) == [f"differs: {OWN} (Sutra's own file, P87: pinned sha256 {sha(OWN_BYTES)}, found {sha(CHANGED_BYTES)})"]


# mutation: let write() write or remove a Pinned file (or existing() miss it, so it counts as a stray one) -> this test goes red
def test_writing_never_makes_changes_or_removes_an_own_file(monkeypatch, tmp_path):
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, own={OWN: sha(OWN_BYTES)})
    (dest / OWN).parent.mkdir(parents=True, exist_ok=True)
    (dest / OWN).write_bytes(b"edited by someone\n")
    module.write(files, dest)
    assert (dest / OWN).read_bytes() == b"edited by someone\n"      # kept as it is: `--check` is what names it
    stray = dest / "sutra_app/engine/conditions/other.json"
    stray.write_text("{}\n", encoding="utf-8")
    module.write(files, dest)
    assert not stray.exists() and (dest / OWN).is_file()      # a stray file of the managed folders goes, an own file stays


# mutation: render the second table of VENDORED.md from anything but OWN_FILES, or in another order -> this test goes red
def test_the_second_table_of_vendored_md_is_the_own_files(monkeypatch, tmp_path):
    other = "sutra_app/engine/templates/a/intake.md"
    module, _, dest, files, ranges = mini(monkeypatch, tmp_path, own={OWN: sha(OWN_BYTES), other: sha(b"x\n")})
    text = files[module.VENDORED_MD].decode("utf-8")
    tail = text.split("## Sutra's own data files\n")[1]
    assert tail == (module.OWN_NOTE + "\n\n| Sutra's file | Patch | sha256 |\n|---|---|---|\n"
                    f"| `{OWN}` | P87 | `{sha(OWN_BYTES)}` |\n| `{other}` | P87 | `{sha(b'x' + chr(10).encode())}` |\n")      # by path


# ---- (2) the script's tables -------------------------------------------------------------------------------------------

def md_patch_ids():
    table = MD.read_text(encoding="utf-8").split("## Files")[0]
    return re.findall(r"^\| (P\d+) \|", table, re.M)


# mutation: delete the Edits of one patch (P97's overlay, say) or its PATCH_NOTES row -> this test goes red
def test_the_pins_hold_every_patch_of_the_table_p1_to_p98_with_its_edit_and_its_note():
    module = vendor_module()
    ids = md_patch_ids()
    assert set(module.PATCH_NOTES) == set(ids), "VENDORED.md is the script's own render: the same patches"
    # P15 is a data patch (`scrub_seed_index`), every other patch is made of Edits; P1 is the counted rule and has its anchor edit besides
    assert {e.patch for e in module.EDITS} == set(ids) - {"P15"}
    missing = [f"P{n}" for n in range(1, 99) if f"P{n}" not in ids]
    assert missing == ["P6", "P13", "P20", "P32", "P36", "P37", "P38", "P39", "P40", "P44", "P45", "P53"] + [f"P{n}" for n in range(71, 80)] + ["P88", "P90"], \
        "every patch number up to P98 is in the table but the ones that never were or were retired (VENDORED.md, test_engine_vendor.py)"


# mutation: add an Edit for a patch that has no note (or a note for a patch no file row names) -> this test goes red
def test_every_patch_a_file_row_names_has_a_note_and_every_note_a_file_row():
    module = vendor_module()
    named = {p for row in re.findall(r"^\| `[^`]+` \| `[^`]+` \| ([^|]+?) \| `[0-9a-f]{64}` \| `[0-9a-f]{64}` \|$", MD.read_text(encoding="utf-8"), re.M)
             for p in row.split(",") if p != "-"}
    assert named == set(module.PATCH_NOTES)


# mutation: change one sha256 of OWN_FILES, or add a file to the folders without adding it there -> this test goes red
def test_the_pinned_own_files_are_the_second_table_and_the_files_on_disk():
    module = vendor_module()
    section = MD.read_text(encoding="utf-8").split("## Sutra's own data files")[1]
    table = dict(re.findall(r"^\| `([^`]+)` \| P87 \| `([0-9a-f]{64})` \|$", section, re.M))
    assert table == module.OWN_FILES and len(table) == 8      # D729: the page form's intake and charter; D781: the goal generic
    for rel, digest in module.OWN_FILES.items():
        assert sha((REPO / rel).read_bytes()) == digest, rel


# mutation: pin a file that J2 has too (an own file in the J2 tables) -> this test goes red
def test_an_own_file_is_never_a_file_j2_has(tmp_path):
    module = vendor_module()
    rows = re.findall(r"^\| `([^`]+)` \| `([^`]+)` \|", MD.read_text(encoding="utf-8").split("## Files")[1], re.M)
    assert not set(module.OWN_FILES) & {vendored for vendored, _ in rows}


# ---- (3) the real tree against the real pin ---------------------------------------------------------------------------------------

@needs_history
def test_extracting_the_pin_gives_the_files_of_prototypes_j2_without_its_two_leading_folders(tmp_path):
    module = vendor_module()
    assert module.extract_pin(PIN[:12], tmp_path) == PIN
    want = subprocess.run(["git", "-C", str(REPO), "show", f"{PIN}:prototypes/j2/j2.py"], capture_output=True, check=True).stdout
    assert (tmp_path / "j2.py").read_bytes() == want
    assert (tmp_path / "agents" / "j2" / "identity.md").is_file() and not (tmp_path / "prototypes").exists()


# mutation: add a character to one line of any managed file, or one entry to OWN_FILES with no file, or drop an Edit -> this test goes red
@needs_history
def test_the_checkout_is_exactly_what_the_pin_and_the_patches_make(capsys):
    module = vendor_module()
    assert module.main(["--from-git", "--check"]) == 0
    out = capsys.readouterr().out
    assert out.splitlines()[-1] == "vendor_j2 --check: 515 files, ok", out      # D729: +2 own files; D781: +1 (templates/goal/generic.json)


def managed_copy(module, files, tmp_path):
    """A copy of every file the script manages, from this checkout, so the tests below can edit it."""
    for rel in files:
        target = tmp_path / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO / rel, target)
    return tmp_path


# mutation: make compare() ignore j2.py, or describe_difference() leave the line or the patch out -> this test goes red
@needs_history
def test_one_hand_edit_to_the_real_engine_is_named_by_file_line_and_patch_and_its_revert_is_clean(tmp_path, capsys):
    module = vendor_module()
    snapshot = tmp_path / "source"
    snapshot.mkdir()
    module.extract_pin(PIN, snapshot)
    built, _, ranges = module.build(module.Source(snapshot, PIN))
    copy = managed_copy(module, built, tmp_path / "copy")
    assert module.compare(built, copy, ranges) == []
    # a hand edit to P89's first line, the import of `model_choice` (it is also in the lines of P8, the import block it sits in)
    target = copy / J2_DEST
    original = target.read_text(encoding="utf-8")
    line = "from . import model_choice      # P89 (D558): Sutra's own module, the table that picks a workflow's model and effort\n"
    assert original.count(line) == 1
    target.write_text(original.replace(line, line.replace("the table", "a table")), encoding="utf-8")
    found = module.compare(built, copy, ranges)
    assert len(found) == 1 and found[0].startswith("differs: sutra_app/engine/j2.py (1 region(s))\n    line 73 (inside P8, P89): expected ")
    assert found[0].split("\n")[1].endswith(
        "expected \"...Sutra's own module, the table that picks a workflow's model and effort\", "
        "found \"...Sutra's own module, a table that picks a workflow's model and effort\"")      # cut 20 characters before the first one that differs
    # and one inside a data file's patch: the `documents` type that P56 added to types.json
    types = copy / "sutra_app/engine/artifacts/types.json"
    types_text = types.read_text(encoding="utf-8")
    types.write_text(types_text.replace('"noun": "documents", "deliverable": true', '"noun": "documentz", "deliverable": true'), encoding="utf-8")
    found = module.compare(built, copy, ranges)
    assert [f.split("\n")[0] for f in found] == ["differs: sutra_app/engine/artifacts/types.json (1 region(s))", "differs: sutra_app/engine/j2.py (1 region(s))"]
    assert found[0].split("\n")[1].startswith("    line 114 (inside P56, P138): expected ")
    types.write_text(types_text, encoding="utf-8")
    target.write_text(original, encoding="utf-8")
    assert module.compare(built, copy, ranges) == []      # the revert is clean
    # one of Sutra's own files, a space added: named with the pinned hash
    own = copy / next(iter(module.OWN_FILES))
    own.write_text(own.read_text(encoding="utf-8") + " ", encoding="utf-8")
    found = module.compare(built, copy, ranges)
    assert len(found) == 1 and found[0].startswith(f"differs: {next(iter(module.OWN_FILES))} (Sutra's own file, P87: pinned sha256 ")


# ---- D625: an overlay may remove an earlier overlay's text only when it names that patch, and takes over the lines it replaced
# mutation: excuse every vanished overlay (or none), or leave the replaced line credited to the superseded patch -> this test goes red
def test_an_overlay_supersedes_only_the_patch_it_names_and_owns_the_lines_it_replaced():
    module = vendor_module()
    base = module_edit("P46", "line 5\n", "line 5\nadded a\nadded b\nadded c\n")
    earlier = over("P100", "added a\nadded b\nadded c\n", "over a\nover b\nover c\n")
    undeclared = over("P148", "over b\n", "new b\n")
    with pytest.raises(module.VendorError, match="after all edits overlay P100 appears 0 time"):
        module.apply_edits(MINI, (base, earlier, undeclared), name="j2.py")
    declared = module.Over("P148", "j2.py", "over b\n", "new b\n", supersedes=("P100",))
    text, ranges = module.apply_edits(MINI, (base, earlier, declared), name="j2.py")
    assert text.splitlines()[4:9] == ["line 5", "over a", "new b", "over c", "line 6"]
    assert ranges["P148"] == [(7, 7)] and ranges["P100"] == [(6, 6), (8, 8)], ranges      # the middle line is P148's alone
    other = module.Over("P148", "j2.py", "over b\n", "new b\n", supersedes=("P99",))      # naming another patch excuses nothing
    with pytest.raises(module.VendorError, match="after all edits overlay P100 appears 0 time"):
        module.apply_edits(MINI, (base, earlier, other), name="j2.py")
