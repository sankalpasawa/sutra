"""D583 (bug B-0008): Audit of a folder did not get `test_review.py` ("not received; no render check ran").
P104: an item of a folder or document charter that names JavaScript errors was rewritten into the page gate and given the render
check, which a folder never has, so the item could never pass and Identity's own check for it (the test file) was thrown away.
`-k b0008` selects all. Made-up data only, in pytest temp folders; no network, no model."""
from pathlib import Path

from test_engine_patches import FT, intake, j2, j2ft, make_run, mock_mode, site_run, sort_run  # noqa: F401

TEST = "tests/test_review.py"
REVIEW = "The review page loads with no JavaScript errors."
SECOND = "tests/test_review.py passes and covers the review page."
RUN_TEST = {"type": "test-passed", "target": TEST, "expect": True}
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
