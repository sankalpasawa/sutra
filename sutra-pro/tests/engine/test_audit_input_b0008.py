"""D583 (bug B-0008): Audit of a folder did not get `test_review.py` ("not received; no render check ran"). Two causes, both here.
P104: an item of a folder or document charter that names JavaScript errors was rewritten into the page gate and given the render
check, which a folder never has, so the item could never pass and Identity's own check for it (the test file) was thrown away.
P105: over the limit, the test file the charter names for the folder's own test condition goes to Audit with the files the item
checks name, not last in path order. `-k b0008` selects all. Made-up data only, in pytest temp folders; no network, no model."""
from pathlib import Path

import pytest
from test_audit_input_cut import FOLDER_LABEL, LIMIT, NOTE, ROW_KEYS, audit, blk, chk, cut_rows, folder, warnings
from test_engine_patches import FT, intake, j2, j2ft, make_run, mock_mode, site_run, sort_run  # noqa: F401

TEST = "tests/test_review.py"
REVIEW = "The review page loads with no JavaScript errors."
SECOND = "tests/test_review.py passes and covers the review page."
RUN_TEST = {"type": "test-passed", "target": TEST, "expect": True}
SPEC = ["The brief's own data is described in the notes."]
ITEMS = [REVIEW, SECOND]


# ------------------------------------------------------------------------------------------------ P104: the gate is a page's
def charter(run, monkeypatch, done_when, checks):
    run.goal = None
    intake(run, monkeypatch, done_when, checks)
    return run.goal


def test_b0008_p104_a_folder_charter_keeps_an_item_that_names_javascript_errors(j2ft, sort_run, monkeypatch):
    """The reply is Identity's charter for a folder run: an item about the review page, with a test as its check."""
    run = sort_run[0]()
    assert run.folder and not run.doc
    goal = charter(run, monkeypatch, ITEMS, [RUN_TEST, RUN_TEST])
    assert goal["done_when"] == ITEMS
    assert goal["item_checks"] == {REVIEW: RUN_TEST, SECOND: RUN_TEST}
    assert j2ft.GATE_TEXT not in goal["done_when"] and j2ft.GATE_TEXT not in goal["item_checks"]
    assert all(c["type"] != "render-check" for c in goal["item_checks"].values())


def test_b0008_p104_a_document_charter_keeps_an_item_that_names_js_errors(j2ft, tmp_path, monkeypatch):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261208-100001-0b08")
    run._apply_output("prd")
    run.request = "A PRD for the review page"
    assert run.doc and not run.folder
    item = "The PRD says the page must show no JS errors."
    heading = {"type": "heading-present", "target": "Overview", "expect": True}
    goal = charter(run, monkeypatch, [item, "The PRD has an overview."], [heading, heading])
    assert goal["done_when"] == [item, "The PRD has an overview."]
    assert goal["item_checks"][item] == heading and j2ft.GATE_TEXT not in goal["item_checks"]


def test_b0008_p104_a_page_charter_still_turns_that_item_into_the_gate(j2, site_run, monkeypatch):
    """The website's own gate is as it was: the item's text is the fixed gate text and its check is the render check, whatever
    Identity sent for it."""
    fe = {"type": "file-exists", "target": "index.html", "expect": True}
    goal = charter(site_run, monkeypatch, ["The list names each file's size.", "The page has no JavaScript errors."], [fe, fe])
    assert goal["done_when"] == ["The list names each file's size.", j2.GATE_TEXT]
    assert goal["item_checks"][j2.GATE_TEXT] == {"type": "render-check"}
    assert goal["item_checks"]["The list names each file's size."] == fe


def test_b0008_p104_the_folder_item_is_judged_by_its_own_test_and_can_pass(j2ft, sort_run, monkeypatch):
    """The item the page gate used to block now has a check code can run on a folder: its test, rerun by code. Before, the row
    was BLOCKED_BY_EVIDENCE with "the render check didn't run" and the cause no_browser, whatever Audit said."""
    run = sort_run[0]()
    goal = charter(run, monkeypatch, ITEMS, [RUN_TEST, RUN_TEST])
    tests = Path(run._out_dir()) / "tests"
    tests.mkdir()
    (tests / "test_review.py").write_text("print('the review page renders')\n", encoding="utf-8")
    rows = [{"id": "F-1", "item": 1, "criterion": REVIEW, "verdict": "PASS", "pass": True, "severity": "low", "note": "the test shows it"}]
    mech = {}
    run._item_check_gate(rows, run._out_text(), mech)
    assert rows[0]["verdict"] == "PASS" and rows[0]["pass"] is True and "not_run" not in mech
    assert goal["item_checks"][REVIEW]["type"] == "test-passed"


# ------------------------------------------------------------------------------------------------ P105: the charter's test goes first
def pulse():
    """A folder over the limit whose test sorts last in path order (the files of the runs of bug B-0008, made up)."""
    return {"a.md": "a" * 100_000, "b.py": "b" * 45_000, "c.py": "c" * 45_000, TEST: "t" * 20_000}


def published(run, monkeypatch, files, test=None, items=SPEC, checks=None):
    """The folder published as the run's newest version; the charter names `test` as its test file when given."""
    for name in files:
        (Path(run._out_dir()) / name).parent.mkdir(parents=True, exist_ok=True)
    stored = folder(run, files, monkeypatch, items=items, checks=checks)
    if test is not None:
        run.goal["test"] = test
    return stored


def test_b0008_p105_without_the_charters_test_the_test_file_is_not_received(sort_run, monkeypatch):
    """The control: path order, the file the rerun runs is last and is not in Audit's text at all."""
    run = sort_run[0]()
    published(run, monkeypatch, pulse())
    _, tail = audit(run, monkeypatch)
    whole = blk("a.md", "a" * 100_000) + "\n" + blk("b.py", "b" * 45_000) + "\n"
    part = blk("c.py", "c" * 45_000)[:LIMIT - len(whole)]
    assert tail.endswith(whole + part) and len(whole + part) == LIMIT
    assert len(blk(TEST, "t" * 20_000)) == 20_029
    note = tail[:-len(whole + part)]
    assert "Not received: tests/test_review.py (20,029 characters)" in note and f"--- {TEST} ---" not in tail[len(note):]


def test_b0008_p105_the_test_the_charter_names_is_received_whole(sort_run, monkeypatch):
    run = sort_run[0]()
    published(run, monkeypatch, pulse(), test=TEST)
    _, tail = audit(run, monkeypatch)
    whole = blk(TEST, "t" * 20_000) + "\n" + blk("a.md", "a" * 100_000) + "\n"
    part = blk("b.py", "b" * 45_000)[:LIMIT - len(whole)]
    assert tail.endswith(whole + part) and len(whole + part) == LIMIT
    note = tail[:-len(whole + part)]
    assert note.startswith(NOTE) and "2 file(s) are below whole." in note
    assert f"Cut, only its first part is below: b.py ({len(part):,} of 45,013 characters)" in note and len(part) == 29_956
    assert "Not received: c.py (45,013 characters)" in note and TEST not in note
    assert [r["file"] for r in cut_rows(run)[-1]["cut"]] == ["b.py"] and cut_rows(run)[-1]["not_received"] == [{"file": "c.py", "chars": 45_013}]
    assert set(cut_rows(run)[-1]) == ROW_KEYS and cut_rows(run)[-1]["mode"] == "packed" and cut_rows(run)[-1]["files"] == 2


def test_b0008_p105_the_charters_test_may_be_written_with_a_dot_slash(sort_run, monkeypatch):
    run = sort_run[0]()
    published(run, monkeypatch, pulse(), test="./tests/test_review.py")
    _, tail = audit(run, monkeypatch)
    whole = blk(TEST, "t" * 20_000) + "\n" + blk("a.md", "a" * 100_000) + "\n"
    assert tail.endswith(whole + blk("b.py", "b" * 45_000)[:LIMIT - len(whole)]) and f"Not received: c.py" in tail


def test_b0008_p105_the_first_test_of_a_list_is_the_one_code_reruns_so_only_it_goes_first(sort_run, monkeypatch):
    """The folder's test condition reruns the first entry of the charter's field (_folder_condition), so only that one is sent first."""
    run = sort_run[0]()
    published(run, monkeypatch, {**pulse(), "tests/test_zz.py": "z" * 40_000}, test=[TEST, "tests/test_zz.py"])
    _, tail = audit(run, monkeypatch)
    whole = blk(TEST, "t" * 20_000) + "\n" + blk("a.md", "a" * 100_000) + "\n"
    assert tail.endswith(whole + blk("b.py", "b" * 45_000)[:LIMIT - len(whole)])
    assert "Not received: c.py (45,013 characters); tests/test_zz.py (40,025 characters)" in tail


def test_b0008_p105_it_goes_with_the_files_the_item_checks_name_in_path_order(sort_run, monkeypatch):
    run = sort_run[0]()
    checks = {SPEC[0]: chk("file-exists", "c.py", True)}
    published(run, monkeypatch, pulse(), test=TEST, checks=checks)
    _, tail = audit(run, monkeypatch)
    whole = blk("c.py", "c" * 45_000) + "\n" + blk(TEST, "t" * 20_000) + "\n" + blk("b.py", "b" * 45_000) + "\n"
    part = blk("a.md", "a" * 100_000)[:LIMIT - len(whole)]
    assert tail.endswith(whole + part) and len(whole + part) == LIMIT
    assert [m["file"] for m in cut_rows(run)[-1]["not_received"]] == [] and [c["file"] for c in cut_rows(run)[-1]["cut"]] == ["a.md"]


@pytest.mark.parametrize("named", ["tests/test_other.py", "../tests/test_review.py", "/tests/test_review.py", ""],
                         ids=["a-file-the-folder-lacks", "outside-the-folder", "absolute", "empty"])
def test_b0008_p105_a_test_that_is_no_file_of_the_folder_changes_nothing(sort_run, monkeypatch, named):
    run, plain = sort_run[0](), sort_run[0]()
    published(run, monkeypatch, pulse(), test=named)
    published(plain, monkeypatch, pulse())
    assert audit(run, monkeypatch)[1].split(NOTE)[1] == audit(plain, monkeypatch)[1].split(NOTE)[1]
    assert cut_rows(run)[-1] == cut_rows(plain)[-1]


def test_b0008_p105_under_the_limit_the_charters_test_changes_nothing(sort_run, monkeypatch):
    run = sort_run[0]()
    stored = published(run, monkeypatch, {"a.md": "a" * 300, "z.py": "z" * 300, TEST: "t" * 300}, test=TEST)
    _, tail = audit(run, monkeypatch)
    assert tail == stored and NOTE not in run._seen[-1][2]
    assert not warnings(run) and cut_rows(run) is None and "input_cuts" not in run.__dict__


def test_b0008_p105_the_note_and_the_reply_format_are_those_of_any_cut(sort_run, monkeypatch):
    """Only the order differs: the same note words, the same reply format, no new key in the row."""
    run, plain = sort_run[0](), sort_run[0]()
    published(run, monkeypatch, pulse(), test=TEST)
    published(plain, monkeypatch, pulse())
    fmt, tail = audit(run, monkeypatch)
    plain_fmt, plain_tail = audit(plain, monkeypatch)
    assert fmt == plain_fmt and tail.count(NOTE) == plain_tail.count(NOTE) == 1
    assert tail.split("\n")[0] == plain_tail.split("\n")[0] and FOLDER_LABEL in run._seen[-1][2]
