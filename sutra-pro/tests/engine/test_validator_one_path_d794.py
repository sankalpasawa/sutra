"""D794: the validator reads what each check type can run (CHECK_READS, beside its runners), never a form. The four rules that refused
plans for the wrong reason in the December runs are fixed: the date rule, Windows paths in a brief, exact facts proved by a test, and bare
element names in a selector."""
import pytest

from test_engine_patches import fresh_j2

SRC = "rosa's bakery menu 8am to 6pm"


@pytest.fixture(scope="module")
def j2v(tmp_path_factory):
    base = tmp_path_factory.mktemp("j2-validator")
    with fresh_j2(base, J2_TYPES_DIR=base / "types") as mod:
        yield mod


def atom(checks, how="Write index.html and test_menu.py", **kw):
    return {"goal": "g", "how": {"kind": "AI", "agent": "Builder", "steps": how}, "constraints": ["x"], "context": ["item 1"],
            "verification": checks, **kw}


def problems(j2v, a, types=None, **kw):
    return j2v.check_problems(a, j2v.squash(SRC), types or j2v.CHECK_TYPES, **kw)


# ---- the runner table is the only source of check types
def test_every_offered_check_type_has_a_runner_and_says_what_it_reads(j2v):
    assert set(j2v.j2_types.GENERIC["check_types"]) == set(j2v.CHECK_READS), "a type offered without a runner, or a runner not offered"
    assert set(j2v.CHECK_TYPES) == set(j2v.CHECK_READS)


def test_a_type_the_path_does_not_offer_is_refused_with_its_name(j2v):
    """Planted: take grep-count out of what is offered, and a grep-count check is refused, naming the type."""
    types = tuple(t for t in j2v.CHECK_TYPES if t != "grep-count")
    out = problems(j2v, atom([{"text": "x", "type": "grep-count", "target": "menu", "expect": 1, "file": "index.html"}]), types)
    assert any("'grep-count'" in p and "allowed" in p for p in out), out
    assert not problems(j2v, atom([{"text": "x", "type": "grep-count", "target": "menu", "expect": 1, "file": "index.html"}]))


# ---- a check of one file names it, on a folder
@pytest.mark.parametrize("check", [
    {"text": "Menu heading", "type": "heading-present", "target": "Menu", "expect": True},
    {"text": "Page parses", "type": "named-test", "target": "page-parses", "expect": True},
    {"text": "menu count", "type": "grep-count", "target": "menu", "expect": 1},
])
def test_a_check_of_one_file_names_its_file_on_a_folder(j2v, check):
    assert any("reads one file" in p for p in problems(j2v, atom([dict(check)]), folder=True))
    assert not any("reads one file" in p for p in problems(j2v, atom([{**check, "file": "notes/plan.md"}]), folder=True))
    assert not any("reads one file" in p for p in problems(j2v, atom([dict(check)]), folder=False))


def test_file_check_reads_the_named_file(j2v, tmp_path):
    (tmp_path / "plan.md").write_text("# Plan\n\n## Menu\n\nBread and buns for the morning.\n", encoding="utf-8")
    (tmp_path / "index.html").write_text("<html><body><form><button type='submit'>Go</button></form></body></html>", encoding="utf-8")
    ok = j2v.file_check({"type": "heading-present", "target": "Menu", "file": "plan.md"}, str(tmp_path))
    no = j2v.file_check({"type": "heading-present", "target": "Prices", "file": "plan.md"}, str(tmp_path))
    page = j2v.file_check({"type": "named-test", "target": "form-has-submit", "file": "index.html"}, str(tmp_path))
    gone = j2v.file_check({"type": "heading-present", "target": "Menu", "file": "missing.md"}, str(tmp_path))
    out = j2v.file_check({"type": "heading-present", "target": "Menu", "file": "../plan.md"}, str(tmp_path / "sub"))
    assert ok["pass"] is True and no["pass"] is False and page["pass"] is True
    assert gone["pass"] is None and "could not run" in gone["evidence"] and out["pass"] is False      # P220: not there yet; outside: refused


# ---- fix 1: the date rule
DATE = {"date": True}


def test_a_date_item_is_met_by_a_test_whose_case_is_named(j2v):
    a = atom([{"text": "t", "type": "test-passed", "target": "test_menu.py", "expect": True}], date_case="early-bird price on 1 May")
    assert not any("depends on a date" in p for p in problems(j2v, a, rules=DATE))


def test_a_date_item_is_met_by_steps_that_set_the_date_control(j2v):
    steps = ["set #reg-date 2026-05-01", "expect-text #price 450"]
    a = atom([{"text": "t", "type": "behavior-steps", "target": steps, "expect": True, "file": "index.html"}],
             how="Write index.html with #reg-date and #price", date_control="#reg-date")
    assert not any("depends on a date" in p for p in problems(j2v, a, rules=DATE))


def test_a_date_item_with_no_check_that_sets_the_date_is_a_guess_never_a_fact(j2v):
    a = atom([{"text": "f", "type": "file-exists", "target": "index.html", "expect": True}])
    got = [p for p in problems(j2v, a, rules=DATE, tag=True) if "depends on a date" in p]
    assert got and all(p.startswith(j2v.GUESS) for p in got), "Identity's date mark is a guess: it warns on the general path"


def test_a_date_item_asks_nothing_where_no_check_can_set_a_date(j2v):
    a = atom([{"text": "f", "type": "facts-present", "target": ["8am"], "expect": True}])
    assert not any("depends on a date" in p for p in problems(j2v, a, types=("facts-present", "file-exists"), rules=DATE))


# ---- fix 3: exact facts proved by a test the build runs
def test_exact_facts_are_proved_by_a_test_too(j2v):
    a = atom([{"text": "t", "type": "test-passed", "target": "test_menu.py", "expect": True}])
    assert not any("must appear exactly" in p for p in problems(j2v, a, rules={"facts": True}))
    b = atom([{"text": "f", "type": "file-exists", "target": "menu.py", "expect": True}])
    assert any("must appear exactly" in p for p in problems(j2v, b, rules={"facts": True}))


# ---- fix 4: element names in selectors
@pytest.mark.parametrize("target", ["button", "body", "li", "#bakes-list li", "#menu > li", "nav a"])
def test_an_element_name_needs_no_creating(j2v, target):
    assert j2v.target_problem(target, j2v.squash("create #bakes-list and #menu"), "", "element-count") is None


def test_an_id_the_atom_never_creates_is_still_named(j2v):
    assert "doesn't tell the builder to create" in (j2v.target_problem("#cart", j2v.squash("create #menu"), "", "element-count") or "")
    assert j2v.target_problem("#cart li", j2v.squash("create #menu"), "", "element-count")


# ---- fix 2: Windows paths in a brief
BRIEF = (r"Use the key C:\Users\sam\keys\gmail-sa.json and the list D:\Downloads\members.csv. "
         r"Mac copies live in /Users/sam/keys/gmail-sa.json.")


def test_a_drive_letter_path_in_a_brief_is_a_named_path(j2v):
    got = j2v.named_paths(BRIEF)
    assert r"C:\Users\sam\keys\gmail-sa.json" in got and r"D:\Downloads\members.csv" in got and "/Users/sam/keys/gmail-sa.json" in got


@pytest.mark.skipif(__import__("os").sep != "\\", reason="a Windows folder is a folder only on Windows")
def test_the_folder_of_a_named_windows_file_is_named(j2v):
    src = [j2v.squash(BRIEF)]
    assert j2v.real_run_named(r"C:\Users\sam\keys", src) and j2v.real_run_named(r"D:\Downloads", src)
    assert not j2v.real_run_named(r"C:\Users\sam", src), "a folder further up is not named"


def test_deleting_a_runner_row_takes_its_type_out_of_every_list(j2v, tmp_path, monkeypatch):
    """Planted (review F5): with named-test's runner row gone, a run offers no named-test and refuses one by name."""
    monkeypatch.delitem(j2v.CHECK_READS, "named-test")
    run = j2v.J2Run(run_dir=tmp_path / "runs" / "j2-20261221-140000-0001")
    j2v.j2_types.declare("runner_probe", "Runner probe")
    run._apply_output("runner_probe")
    assert "named-test" not in run.out["check_types"]
    out = problems(j2v, atom([{"text": "p", "type": "named-test", "target": "page-parses", "expect": True, "file": "index.html"}]),
                   run.out["check_types"])
    assert any("'named-test'" in p and "allowed" in p for p in out), out
