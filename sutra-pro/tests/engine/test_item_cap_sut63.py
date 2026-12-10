"""D599 (bug SUT-63, patch P119): a done-when item is at most 600 characters, once, where it enters the run.

The library holds every copy of an item to 600 (`goal.MAX_ITEM_CHARS`, the `covers_text` items of `RegisteredWorkflow`). The engine copies
the text verbatim into goal.json, charter_items, item_checks and every registered workflow, and nothing limited it, so an item over 600
made a `record_warning` at every save of workflows.json and goal.json (the records gate is in log mode). Cutting only the copies would
break the exact-text matching (`t in crit`), so the item is cut once, at entry: Identity's charter and the item made from an audit finding.
Made-up data only; mock mode, no network, no model. The reporter's run folder was not available: the long item is built here."""
import json
from pathlib import Path

from test_engine_patches import BREW_LAB, intake, j2, make_run, mock_mode, say, site_run  # noqa: F401

from sutra_app.library import goal as goal_lib
from sutra_app.library.records import check_record
from sutra_app.library.workflow import RegisteredWorkflow

LONG = "The page shows the full menu with prices for every drink and every snack, " + "and it keeps the wording short and plain for a phone. " * 14
FE = {"type": "file-exists", "target": "index.html", "expect": True}


def words(n, prefix="word"):
    return " ".join(f"{prefix}{i}" for i in range(n))


# ---------------------------------------------------------------------------------------------------------- the helpers
def test_the_engine_item_cap_is_the_librarys_one_constant(j2):
    """D599: one constant, not three copies held equal by a test: the engine's ITEM_MAX is the goal's MAX_ITEM_CHARS, and the covers_text item limit is the same name."""
    covers = RegisteredWorkflow.model_json_schema()["properties"]["covers_text"]["items"]
    assert j2.ITEM_MAX is goal_lib.MAX_ITEM_CHARS or j2.ITEM_MAX == goal_lib.MAX_ITEM_CHARS
    assert covers["maxLength"] == goal_lib.MAX_ITEM_CHARS


def test_no_literal_item_limit_is_left_in_the_engine_cap_or_in_covers_text():
    """D599 (0.17.4): the three copies of 600 became one constant, `goal.MAX_ITEM_CHARS`; both places name it."""
    root = Path(__file__).resolve().parents[2] / "sutra_app"
    engine = (root / "engine" / "j2.py").read_text(encoding="utf-8")
    assert "ITEM_MAX = 600" not in engine and "from sutra_app.library.goal import MAX_ITEM_CHARS as ITEM_MAX" in engine
    line = next(t for t in (root / "library" / "workflow.py").read_text(encoding="utf-8").splitlines() if t.strip().startswith("covers_text:"))
    assert "max_length=600" not in line and "max_length=MAX_ITEM_CHARS" in line


def test_cap_item_keeps_a_short_item_cuts_a_long_one_at_a_word_and_is_idempotent(j2):
    same = "x" * 600
    assert j2.cap_item(same) is same
    spaced = "  a short item  "
    assert j2.cap_item(spaced) is spaced      # not even stripped: an item within the limit is never touched
    assert j2.cap_item(None) is None and j2.cap_item(7) == 7
    text = words(200)
    assert len(text) > 600
    out = j2.cap_item(text)
    assert len(out) <= 600 and out.endswith("…")
    assert text.startswith(out[:-1]) and text[len(out) - 1] == " ", "cut at a word boundary: the next character was a space"
    assert j2.cap_item(out) == out and j2.cap_item(j2.cap_item(text)) == out
    assert len(j2.cap_item("y" * 5000)) == 600      # no space at all: a hard cut that still ends within the limit
    assert j2.cap_item("z" * 601).endswith("…") and len(j2.cap_item("z" * 601)) == 600
    assert j2.cap_item("a" * 590 + " " * 30) == "a" * 590      # over the limit only by trailing spaces: stripped, not cut


def test_an_item_of_exactly_the_limit_is_untouched_even_when_it_has_spaces_at_its_ends(j2):
    """Review of 0.17.4 wave 3 (mutant: `<` for `<=` in the first test of cap_item survived): an item of exactly 600 characters comes back as it is,
    not stripped; one character more is stripped first and cut only if it is still too long."""
    padded = " " + "y" * 598 + " "
    assert len(padded) == 600 and j2.cap_item(padded) is padded
    over = " " + "y" * 598 + "  "
    assert len(over) == 601 and j2.cap_item(over) == "y" * 598      # the limit is the item's own length, so stripping brings it within it


def test_cap_items_keeps_two_items_that_differ_only_after_the_limit_distinct(j2):
    head = words(100)
    one, two = head + " " + "tail one " * 30, head + " " + "tail two " * 30
    assert len(one) > 600 and len(two) > 600 and one[:600] == two[:600]
    short = "A short item."
    out, cut = j2.cap_items([one, short, two, short])
    assert cut == [0, 2]
    assert out[1] == out[3] == short, "an item that was not cut keeps its text, a duplicate stays a duplicate"
    assert all(len(t) <= 600 for t in out) and out[0] != out[2] and out[2].endswith(" (2)")
    assert j2.cap_items([short, short]) == ([short, short], [])
    # a cut item that equals an uncut one is the one renamed
    uncut = j2.cap_item(one)
    out, cut = j2.cap_items([uncut, one])
    assert cut == [1] and out[0] == uncut and out[1] != uncut and len(out[1]) <= 600


# ---------------------------------------------------------------------------------------------------------- the charter
def test_the_charter_cuts_a_long_done_when_item_once_so_every_copy_agrees(j2, site_run, monkeypatch):
    run = site_run
    other = "The page lists new files."
    intake(run, monkeypatch, [LONG, other, "x" * 600], [FE, FE, FE])
    g = run.goal
    assert len(LONG) > 600
    cut, kept, exact = g["done_when"]
    assert len(cut) <= 600 and cut.endswith("…") and LONG.startswith(cut[:-1].rstrip())
    assert kept == other and exact == "x" * 600, "the other items are byte for byte what Identity sent"
    assert cut in g["item_checks"] and LONG not in g["item_checks"]
    assert cut in g["charter_items"] and LONG not in g["charter_items"]
    assert [e["detail"] for e in run.events if e["type"] == "item_capped"] == ["done-when item(s) 1 cut to 600 characters"]
    run.goal = None
    run.events.clear()
    intake(run, monkeypatch, ["x" * 600, other], [FE, FE])
    assert not [e for e in run.events if e["type"] == "item_capped"]


# ---------------------------------------------------------------------------------------------------------- a whole run
def test_a_run_with_a_long_done_when_item_saves_no_record_warning(j2, make_run, monkeypatch):
    run = make_run()
    real = run.call

    def call(fn, *a, **kw):
        reply = real(fn, *a, **kw)
        if fn == "identity" and isinstance(reply, dict) and (reply.get("goal") or {}).get("done_when"):
            dw = list(reply["goal"]["done_when"])
            dw[0] = (dw[0] if isinstance(dw[0], str) else dw[0].get("criterion", "")) + " " + words(140)
            reply = {**reply, "goal": {**reply["goal"], "done_when": dw}}
        return reply
    monkeypatch.setattr(run, "call", call)
    say(run, BREW_LAB)
    folder = Path(run.dir)
    goal = json.loads((folder / "goal.json").read_text(encoding="utf-8"))
    rows = json.loads((folder / "workflows.json").read_text(encoding="utf-8"))
    check_record("workflows.json", rows)      # raises RecordRejected without P119: "covers_text.0: String should have at most 600 characters"
    check_record("goal.json", goal)      # and here "site.done_when.0: ..." (goal.json is exposed to the same text)
    assert len(goal["done_when"][0]) <= 600 and goal["done_when"][0].endswith("…"), "the reply's long item was cut"
    covering = [w for w in rows if w.get("covers_text") and goal["done_when"][0] in w["covers_text"]]
    assert covering, "exact-text matching survived: a workflow still covers item 1 by its text"
    assert all(len(t) <= 600 for w in rows for t in w.get("covers_text") or [])
    live = next(w for w in run.workflows if w["id"] == covering[0]["id"])
    assert 1 in run._wf_items(live)


# ---------------------------------------------------------------------------------------------------------- a finding
def finding_run(site_run, monkeypatch):
    run = site_run
    intake(run, monkeypatch, ["The page lists new files.", "The page shows the date."], [FE, FE])
    run.audits = [{"extra_issues": [{"id": "F-9", "criterion": LONG, "verdict": "NEEDS_REVISION"}], "results": []}]
    return run


def test_an_audit_finding_criterion_over_the_cap_becomes_one_capped_item_and_is_not_added_twice(j2, site_run, monkeypatch):
    run = finding_run(site_run, monkeypatch)
    w = {"id": "W-1", "name": "Fix it", "fixes": ["F-9"], "real_run": {"checks": []}}
    for x in run.workflows:      # the items the finding is not about count as built, so the finding is the one without an item
        x["status"] = "done"
    found, why = run._real_run_finding(w, [], set())
    assert why is None and found and found["id"] == "F-9"
    n = run._item_from_finding(found, w)
    g = run.goal
    added = g["done_when"][-1]
    assert len(added) <= 600 and added.endswith("…") and added == g["charter_items"][n - 1] and added in run.finding_items
    assert added in g["item_checks"] and LONG not in g["item_checks"]
    check_record("goal.json", g)
    again = run._real_run_finding(w, [], set())
    assert again == (None, None), "the same finding is not added a second time"
