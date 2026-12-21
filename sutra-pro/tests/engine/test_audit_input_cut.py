"""D476 (P58): a cut of Audit's input is never silent. Over SITE_LIMIT a folder is sent as whole files, the item checks' files
first, then the first part of one file; the prompt, the chat, an event and a row of input_cuts.json say what was cut and what
was not received. A document, or a folder that changed since it was published, gets the plain cut (mode "fallback") and says so
the same four ways. `-k audit_input_cut` selects all. Made-up data only, in pytest temp folders; no network, no model.

D602 (P125): the Audit limit is SITE_LIMIT (150,000) in mock mode, which is every test above the `audit_input_window` ones, and more
for a model with the room (`llm.audit_limit`); the `audit_input_window` tests below give the run models by patching `llm.call_models`."""
import json
from pathlib import Path

import pytest
from test_engine_patches import FT, j2ft, mock_mode, sort_run  # noqa: F401

from sutra_app.engine.capabilities import register
from sutra_app.library import records as R

LIMIT = 150_000      # SITE_LIMIT, and the Audit limit in mock mode (D602: no model, no window)
FOLDER_LABEL = "(every file in its folder, each after a --- path --- line):\n"
DOC_LABEL = "(markdown):\n"
NOTE = "NOT ALL OF IT IS BELOW"
RULES = ("Judge only what you received.", "BLOCKED_BY_EVIDENCE", "File no NEEDS_REVISION about text you did not receive.",
         "Say in read what you did not receive.")
ROW_KEYS = {"call", "function", "version", "mode", "input", "kept", "chars", "files", "cut", "not_received"}
ITEMS = ["The folder holds the notes.", "The folder holds the script."]


def blk(name, text):
    """A file's block as _out_text writes it: its path line and its text."""
    return f"--- {name} ---\n{text}"


def big():
    return {"a.md": "a" * 100_000, "b.py": "b" * 80_000, "c.py": "c" * 80_000, "d.py": "d" * 300}


def small():
    return {"f1.md": "m" * 300, "f2.md": "n" * 300}


def chk(type, target, expect=None):
    return {"type": type, "target": target, "expect": expect}


def folder(run, files, monkeypatch, items=ITEMS, checks=None):
    """The files written into the run's output folder and published as its newest version -> the stored text."""
    for name, text in files.items():
        (Path(run._out_dir()) / name).write_text(text, encoding="utf-8")
    run.goal = {"statement": "x", "done_when": list(items), **({"item_checks": checks} if checks is not None else {})}
    run.cycle = 1
    run.workflows = [{"id": "W-1", "name": "Build the folder", "status": "done", "cycle": 1, "cost": 4, "charged": True, "section": "W-1",
                      "covers_text": list(items), "covers": list(range(1, len(items) + 1)), "atoms": [], "outputs": [],
                      "item_status": {t: {"status": "built", "reason": ""} for t in items}}]      # every item is paid for and built
    monkeypatch.setattr(run, "_conditions", lambda built, mech=None: [])      # one of them reruns a test file
    run.sites = [run._out_text()]
    return run.sites[-1]


def seen(run, monkeypatch):
    """Every call of the run as (function, reply format, prompt), in order."""
    calls, real = [], run.call
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: calls.append((fn, fmt, task)) or real(fn, fmt, task, *a, **k))
    return calls


def rest_of(run):
    """What the Audit call counts besides its prefix and the text: Audit's own last measure if one ran, else the last measured call's (`rest_chars`: function -> measure, the last key the latest call)."""
    rests = run.__dict__.get("rest_chars") or {}
    return rests["audit"] if "audit" in rests else next(reversed(rests.values()), 0)


def audit(run, monkeypatch, label=FOLDER_LABEL):
    """One _audit_doc on the newest version -> (reply format, what follows the label line in the prompt)."""
    calls = seen(run, monkeypatch) if not hasattr(run, "_seen") else run._seen
    run._seen = calls
    run._rest_before = rest_of(run)      # what the audit call is sized by: the measure taken before this call sets its own
    run._audit_doc(run.sites[-1], run.goal["done_when"])
    fn, fmt, task = calls[-1]
    assert fn == "audit" and task.count(label) == 1
    return fmt, task.split(label)[1]


def warnings(run):
    return [m["text"] for m in run.chat if m.get("warning")]


def cut_events(run):
    return [e["detail"] for e in run.events if e["type"] == "input_cut"]


def cut_rows(run):
    p = Path(run.dir) / "input_cuts.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def document(j2ft, tmp_path, monkeypatch):
    """A run of the document form (project work, D591): one markdown text of 160,005 characters."""
    register(j2ft)
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-100001-0a0a")
    run._apply_output("project")
    assert run.doc and not run.folder
    run.goal = {"statement": "x", "done_when": list(ITEMS)}
    monkeypatch.setattr(run, "_conditions", lambda built, mech=None: [])
    run.sites = ["# T\n\n" + "x" * 160_000]
    return run


def changed_folder(sort_run, monkeypatch):
    """F-big published, then one of its files changed on disk with no new version."""
    run = sort_run[0]()
    folder(run, big(), monkeypatch)
    (Path(run._out_dir()) / "d.py").write_text("changed after the version was published", encoding="utf-8")
    return run


# ------------------------------------------------------------------------------------------------ AC-3: the failing-first test
def test_audit_input_cut_the_prompt_names_what_was_cut_and_not_received(sort_run, monkeypatch):
    run, plain = sort_run[0](), sort_run[0]()
    stored = folder(run, big(), monkeypatch)
    folder(plain, small(), monkeypatch)
    fmt, tail = audit(run, monkeypatch)
    text = "\n".join([blk("a.md", "a" * 100_000), blk("d.py", "d" * 300), blk("b.py", "b" * 80_000)])[:LIMIT]
    assert tail.endswith(text)
    note = tail[:-len(text)]
    part = LIMIT - len(blk("a.md", "a" * 100_000)) - 1 - len(blk("d.py", "d" * 300)) - 1
    assert note.startswith(NOTE) and note.endswith("\n\n")
    assert f"v1 is {len(stored):,} characters and you get at most 150,000. 2 file(s) are below whole." in note
    assert f"Cut, only its first part is below: b.py ({part:,} of {len(blk('b.py', 'b' * 80_000)):,} characters)" in note
    assert f"Not received: c.py ({len(blk('c.py', 'c' * 80_000)):,} characters)" in note
    assert all(r in note for r in RULES) and "a.md" not in note and "d.py" not in note
    assert fmt == audit(plain, monkeypatch)[0]      # the reply format is the one of a call that cuts nothing


# ------------------------------------------------------------------------------------------------ AC-1
@pytest.mark.parametrize("checks", [None, {ITEMS[1]: chk("file-exists", "f2.md", True)}], ids=["no-item-checks", "a-file-check"])
def test_audit_input_cut_under_the_limit_nothing_changes(sort_run, monkeypatch, checks):
    run = sort_run[0]()
    stored = folder(run, small(), monkeypatch, checks=checks)
    assert stored == blk("f1.md", "m" * 300) + "\n" + blk("f2.md", "n" * 300)
    fmt, tail = audit(run, monkeypatch)
    assert tail == stored and NOTE not in run._seen[-1][2]
    assert not warnings(run) and not cut_events(run) and cut_rows(run) is None
    assert "input_cuts" not in run.__dict__      # review R1-4: nothing is made on the run either


# ------------------------------------------------------------------------------------------------ AC-2
def test_audit_input_cut_whole_files_then_one_cut_file(sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, big(), monkeypatch)
    _, tail = audit(run, monkeypatch)
    whole = blk("a.md", "a" * 100_000) + "\n" + blk("d.py", "d" * 300) + "\n"
    part = blk("b.py", "b" * 80_000)[:LIMIT - len(whole)]
    assert tail.endswith(whole + part) and len(whole + part) == LIMIT
    assert len(part) < len(blk("b.py", "b" * 80_000)) and "--- c.py ---" not in tail


# ------------------------------------------------------------------------------------------------ AC-4
def test_audit_input_cut_each_cut_call_leaves_one_row_and_keeps_earlier_rows(sort_run, monkeypatch):
    run = sort_run[0]()
    stored = folder(run, big(), monkeypatch)
    builder = {"call": 3, "workflow": "W-2", "input": "the requirements document", "kept": 20000, "chars": 31000}
    (Path(run.dir) / "input_cuts.json").write_text(json.dumps([builder]), encoding="utf-8")      # an earlier session's row
    assert "input_cuts" not in run.__dict__
    before = run.calls
    audit(run, monkeypatch)
    audit(run, monkeypatch)
    rows = cut_rows(run)
    assert len(rows) == 3 and rows[0] == builder and "mode" not in rows[0]
    part = LIMIT - len(blk("a.md", "a" * 100_000)) - 1 - len(blk("d.py", "d" * 300)) - 1
    for n, row in enumerate(rows[1:], 1):
        assert set(row) == ROW_KEYS
        assert row == {"call": before + n, "function": "audit", "version": 1, "mode": "packed", "input": run._out_rel(),
                       "kept": LIMIT, "chars": len(stored), "files": 2,
                       "cut": [{"file": "b.py", "kept": part, "chars": 80_013}], "not_received": [{"file": "c.py", "chars": 80_013}]}
    assert [c.family for c in R.check_record("input_cuts.json", rows)] == ["run_file.list"]      # the record gate takes the file


# ------------------------------------------------------------------------------------------------ AC-5
def test_audit_input_cut_one_event_and_one_warning(sort_run, monkeypatch):
    run = sort_run[0]()
    stored = folder(run, big(), monkeypatch)
    audit(run, monkeypatch)
    (event,), (said,) = cut_events(run), warnings(run)
    for text in (event, said):
        assert "v1" in text and f"{len(stored):,}" in text and "150,000" in text and "1 file(s) cut, 1 not received" in text
    assert "b.py" in said and "c.py" in said and "a.md" not in said and "d.py" not in said
    assert [m["who"] for m in run.chat if m.get("warning")] == ["system"]


# ------------------------------------------------------------------------------------------------ AC-6
def test_audit_input_cut_the_warning_names_ten_files_and_counts_the_rest(sort_run, monkeypatch):
    run = sort_run[0]()
    names = [f"f{n:02d}.py" for n in range(1, 15)]
    folder(run, {"a.md": "a" * 149_000, **{n: "f" * 2_000 for n in names}}, monkeypatch)
    audit(run, monkeypatch)
    row = cut_rows(run)[-1]
    assert [c["file"] for c in row["cut"]] == ["f01.py"] and [m["file"] for m in row["not_received"]] == names[1:]
    assert row["files"] == 1 and row["kept"] == LIMIT
    (said,) = warnings(run)
    assert [n for n in names if n in said] == names[:10] and said.count("+4 more files") == 1 and "and 4 more" not in said
    assert "1 file(s) cut, 13 not received" in said


# ------------------------------------------------------------------------------------------------ AC-8
def test_audit_input_cut_changes_no_verdict_and_adds_no_key(j2ft, sort_run, monkeypatch):
    assert j2ft.SITE_LIMIT == LIMIT      # NFR-2; D602: still 150,000, the floor of the Audit limit and the page audit's cut

    def judged(limit):
        monkeypatch.setattr(j2ft, "SITE_LIMIT", limit)
        run = sort_run[0]()
        folder(run, big(), monkeypatch)
        reply = {"say": "@Identity Checked.", "read": "what was received", "next": "Identity", "findings": [
            {"id": "F-1", "item": 1, "criterion": ITEMS[0], "verdict": "BLOCKED_BY_EVIDENCE", "severity": "high", "confidence": "high",
             "evidence": "c.py was not received"},
            {"id": "F-2", "item": 2, "criterion": ITEMS[1], "verdict": "PASS", "severity": "low", "confidence": "high",
             "evidence": "a.md holds the notes"}],
            "rubric": [{"id": rid, "verdict": "PASS", "evidence": "e"} for rid, _ in run.out["rubric"]]}
        monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: json.loads(json.dumps(reply)))
        run._turn_audit({})
        tally = [m["text"] for m in run.chat if "Findings (code tally)" in m["text"]]
        return run, run.audits[-1], tally

    cut_run, cut, cut_tally = judged(LIMIT)
    plain_run, plain, plain_tally = judged(10 ** 6)
    assert len(cut_run.sites[-1]) > LIMIT and cut_rows(plain_run) is None      # the first run is over the limit; the second was not cut
    assert cut == plain and cut_tally == plain_tally and len(cut_tally) == 1
    assert [x["verdict"] for x in cut["results"]] == ["BLOCKED_BY_EVIDENCE", "PASS"] and cut["all_pass"] is False
    assert R.check_record("audits.json", json.loads((Path(cut_run.dir) / "audits.json").read_text(encoding="utf-8")))


# ------------------------------------------------------------------------------------------------ AC-9
def test_audit_input_cut_a_document_is_cut_at_the_limit_and_says_so(j2ft, tmp_path, monkeypatch):
    run = document(j2ft, tmp_path, monkeypatch)
    doc = run.sites[-1]
    _, tail = audit(run, monkeypatch, DOC_LABEL)
    assert tail.endswith(doc[:LIMIT]) and len(tail) > LIMIT
    note = tail[:-LIMIT]
    assert len(doc) == 160_005
    assert note.startswith(NOTE) and "v1 is 160,005 characters and you get only the first 150,000." in note
    assert all(r in note for r in RULES)
    (row,) = cut_rows(run)
    assert set(row) == ROW_KEYS and row["mode"] == "fallback" and row["function"] == "audit"
    assert (row["kept"], row["chars"], row["files"], row["cut"], row["not_received"]) == (LIMIT, 160_005, 0, [], [])
    assert len(cut_events(run)) == 1 and len(warnings(run)) == 1


# ------------------------------------------------------------------------------------------------ AC-10
def test_audit_input_cut_codes_own_check_reads_the_folder(sort_run, monkeypatch):
    run = sort_run[0]()
    items = ["a.md is in the folder.", "b.py is in the folder.", "c.py is in the folder."]
    folder(run, big(), monkeypatch, items=items,
           checks={items[0]: chk("file-exists", "a.md", True), items[1]: chk("file-exists", "b.py", True), items[2]: chk("file-exists", "c.py", True)})
    reply = {"say": "@Identity Checked.", "read": "r", "next": "Identity", "findings": [
        {"id": f"F-{i}", "item": i, "criterion": c, "verdict": "PASS", "severity": "low", "confidence": "high", "evidence": "e"}
        for i, c in enumerate(items, 1)], "rubric": [{"id": rid, "verdict": "PASS", "evidence": "e"} for rid, _ in run.out["rubric"]]}
    prompts = []
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: prompts.append(task) or reply)
    run._turn_audit({})
    last = next(x for x in run.audits[-1]["results"] if x["criterion"] == items[2])
    assert last["pass"] is True and last["verdict"] == "PASS"
    if cut_rows(run):      # after the patch: c.py is the file this call did not receive
        assert [m["file"] for m in cut_rows(run)[-1]["not_received"]] == ["c.py"] and "--- c.py ---" not in prompts[-1]


# ------------------------------------------------------------------------------------------------ AC-11
def test_audit_input_cut_one_audit_call(sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, big(), monkeypatch)
    run._turn_audit({})
    rows = [json.loads(line) for line in (Path(run.dir) / "calls.jsonl").read_text(encoding="utf-8").splitlines()]
    assert [r["fn"] for r in rows].count("audit") == 1


# ------------------------------------------------------------------------------------------------ AC-12
def test_audit_input_cut_a_page_audit_is_as_before(j2ft, tmp_path):
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-100002-0b0b")
    run._apply_output("website")
    assert not run.doc and not run.folder
    run.goal = {"statement": "x", "done_when": list(ITEMS)}
    run.sites = ["<html><body>" + "<p>some words of a page</p>\n" * 6_000 + "</body></html>"]      # 168,000 characters and more
    run._audit_site(run.sites[-1], run.goal["done_when"])
    assert warnings(run) == [f"Warning: site v1 is {len(run.sites[-1]):,} characters. Audit sees only the first 150,000, so findings "
                             "about the end of the file may be wrong."]
    assert not cut_events(run) and cut_rows(run) is None


# ------------------------------------------------------------------------------------------------ AC-15
def test_audit_input_cut_item_check_files_go_first(sort_run, monkeypatch):
    run = sort_run[0]()
    items = ["c.py is there.", "The test b.py passes.", "c.py is there, said twice.", "zz.py is there.", "The text a.md is shown.",
             "A file above the folder is there.", "A file whose name is a number is there.", "A test that is not named passes."]
    folder(run, big(), monkeypatch, items=items, checks={
        items[0]: chk("file-exists", "c.py", True), items[1]: chk("test-passed", ["b.py"]), items[2]: chk("file-exists", "./c.py", True),
        items[3]: chk("file-exists", "zz.py", True), items[4]: chk("facts-present", "a.md"), items[5]: chk("file-exists", "../a.md", True),
        items[6]: chk("file-exists", 5, True), items[7]: chk("test-passed", [])})      # review R1-4: target_ok refuses both
    _, tail = audit(run, monkeypatch)
    whole = blk("b.py", "b" * 80_000) + "\n" + blk("d.py", "d" * 300) + "\n"
    part = blk("c.py", "c" * 80_000)[:LIMIT - len(whole)]
    assert tail.endswith(whole + part) and "--- a.md ---" not in tail
    row = cut_rows(run)[-1]
    assert row["files"] == 2 and row["cut"] == [{"file": "c.py", "kept": len(part), "chars": 80_013}]
    assert row["not_received"] == [{"file": "a.md", "chars": 100_013}]
    assert not any("zz.py" in str(e) for e in run.events) and not any("zz.py" in w for w in warnings(run))


# ------------------------------------------------------------------------------------------------ AC-19 (review R1-1)
def test_audit_input_cut_the_note_names_two_hundred_files_and_counts_the_rest(sort_run, monkeypatch):
    run = sort_run[0]()
    names = [f"f{n:03d}.py" for n in range(1, 261)]
    folder(run, {"a.md": "a" * 149_000, **{n: "f" * 2_000 for n in names}}, monkeypatch)
    _, tail = audit(run, monkeypatch)
    note = tail[:-LIMIT]
    row = cut_rows(run)[-1]
    assert [c["file"] for c in row["cut"]] == names[:1] and len(row["not_received"]) == 259
    (gone,) = [line for line in note.splitlines() if line.startswith("Not received: ")]
    assert "Cut, only its first part is below: f001.py (" in note
    assert [n for n in names if f"{n} (" in gone] == names[1:200]      # 200 names in all, the cut file among them
    assert gone.endswith("; +60 more files") and note.count("more files") == 1 and "and 60 more" not in note


# ------------------------------------------------------------------------------------------------ AC-20 (review R1-6)
def test_audit_input_cut_the_note_names_at_most_8000_characters_of_files(sort_run, monkeypatch):
    run = sort_run[0]()
    names = ["f" + "x" * 190 + f"{n:03d}.py" for n in range(1, 101)]      # 100 files with names of 197 characters
    folder(run, {"a.md": "a" * 149_000, **{n: "f" * 2_000 for n in names}}, monkeypatch)
    _, tail = audit(run, monkeypatch)
    note = tail[:-LIMIT]
    row = cut_rows(run)[-1]
    assert [c["file"] for c in row["cut"]] == names[:1] and [m["file"] for m in row["not_received"]] == names[1:]
    (gone,) = [line for line in note.splitlines() if line.startswith("Not received: ")]
    named = [n for n in names if f"{n} (" in gone]
    entry = len(f"{names[1]} ({len(blk(names[1], 'f' * 2_000)):,} characters)")
    assert named == names[1:1 + len(named)] and 1 <= len(named) < 99      # fewer than the 200 the other cap allows
    rest = f"; +{99 - len(named)} more files"
    assert gone.endswith(rest) and note.count("more files") == 1      # the count is of the files not named
    listed = gone[len("Not received: "):-len(rest)]
    assert len(listed) == len(named) * entry + (len(named) - 1) * 2 <= 8_000 < len(listed) + 2 + entry      # one more would pass the cap
    assert len(note) < 9_000 and len(row["not_received"]) == 99      # the row still names every file


# ------------------------------------------------------------------------------------------------ AC-21 (review R1-3)
@pytest.mark.parametrize("odd", ["item-checks-not-a-dict", "the-file-not-a-list"])
def test_audit_input_cut_an_odd_shape_does_not_stop_a_cut_call(sort_run, monkeypatch, odd):
    run = sort_run[0]()
    stored = folder(run, big(), monkeypatch)
    if odd == "item-checks-not-a-dict":
        run.goal["item_checks"] = [chk("file-exists", "c.py", True)]
    else:
        (Path(run.dir) / "input_cuts.json").write_text(json.dumps({"rows": [{"call": 3}]}), encoding="utf-8")
    sent = run._audit_text(stored, run.goal["done_when"])      # the method itself: no other reader of the charter runs
    rows = cut_rows(run)
    assert isinstance(rows, list) and len(rows) == 1 and rows[0]["mode"] == "packed"      # no file first; no earlier rows
    assert [c["file"] for c in rows[0]["cut"]] == ["b.py"] and [m["file"] for m in rows[0]["not_received"]] == ["c.py"]
    assert sent.startswith(NOTE) and len(cut_events(run)) == 1 and len(warnings(run)) == 1


# ------------------------------------------------------------------------------------------------ AC-16
def test_audit_input_cut_a_changed_folder_gets_the_plain_cut(sort_run, monkeypatch):
    run = changed_folder(sort_run, monkeypatch)
    stored = run.sites[-1]
    _, tail = audit(run, monkeypatch)
    assert tail.endswith(stored[:LIMIT]) and len(tail) > LIMIT
    note = tail[:-LIMIT]
    assert f"v1 is {len(stored):,} characters and you get only the first 150,000." in note
    assert not any(name in note for name in big()) and "Not received:" not in note and "Cut," not in note
    (row,) = cut_rows(run)
    assert (row["mode"], row["files"], row["cut"], row["not_received"], row["kept"]) == ("fallback", 0, [], [], LIMIT)
    assert row["input"] == run._out_rel()


# ------------------------------------------------------------------------------------------------ AC-17
def test_audit_input_cut_pack_files_edges(j2ft):
    pack = j2ft.J2Run.pack_files
    a, b = ("a.txt", "x" * 60, True), ("b.txt", "y" * 39, True)
    assert pack([a, b], 100) == ("x" * 60 + "\n" + "y" * 39, [], [])      # a block that fits exactly to the limit is whole
    text, cut, missing = pack([a, b], 99)      # one less: b.txt is cut at the room left
    assert text == "x" * 60 + "\n" + "y" * 38 and cut == [{"file": "b.txt", "kept": 38, "chars": 39}] and missing == []
    # a file that is not text and does not fit is not received, never cut; the next text file is the cut one
    img, c = ("img.bin", "--- img.bin --- (not text)", False), ("c.txt", blk("c.txt", "c" * 50), True)
    text, cut, missing = pack([a, img, c], 80)
    assert text == "x" * 60 + "\n" + c[1][:19] and len(text) == 80
    assert cut == [{"file": "c.txt", "kept": 19, "chars": len(c[1])}] and missing == [{"file": "img.bin", "chars": len(img[1])}]
    # the room left must hold the path line and one character of the text: "--- c.txt ---\n" is 14 characters
    assert pack([a, c], 60 + 1 + 14) == ("x" * 60, [], [{"file": "c.txt", "chars": len(c[1])}])
    text, cut, missing = pack([a, c], 60 + 1 + 15)
    assert text == "x" * 60 + "\n--- c.txt ---\nc" and cut == [{"file": "c.txt", "kept": 15, "chars": len(c[1])}] and missing == []
    # a file left out does not stop a later one that fits; the files named first go first, each group in the order given
    d = ("d.txt", "z" * 10, True)
    text, cut, missing = pack([a, c, d], 72)
    assert text == "x" * 60 + "\n" + "z" * 10 and cut == [] and missing == [{"file": "c.txt", "chars": len(c[1])}]
    text, cut, missing = pack([a, c, d], 95, {"c.txt", "d.txt", "no-such-file.txt"})
    assert text == c[1] + "\n" + "z" * 10 + "\n" + "x" * 19 and cut == [{"file": "a.txt", "kept": 19, "chars": 60}] and missing == []
    for files, limit in (([a, b], 1), ([a, img, c, d], 70), ([c, a, img], 64), ([img, img], 30)):
        assert len(pack(files, limit)[0]) <= limit
    assert pack([], 10) == ("", [], [])


# ------------------------------------------------------------------------------------------------ AC-18
@pytest.mark.parametrize("kind", ["a-changed-folder", "a-document"])
def test_audit_input_cut_the_fallback_writes_all_four(j2ft, sort_run, tmp_path, monkeypatch, kind):
    """On the plain cut the prompt note, the row, the event and the chat warning are all written."""
    folder_run = kind == "a-changed-folder"
    run = changed_folder(sort_run, monkeypatch) if folder_run else document(j2ft, tmp_path, monkeypatch)
    stored = run.sites[-1]
    total = f"{len(stored):,}"
    _, tail = audit(run, monkeypatch, FOLDER_LABEL if folder_run else DOC_LABEL)
    # 1. the prompt note, before the first 150,000 characters
    assert tail.endswith(stored[:LIMIT]) and len(tail) > LIMIT
    note = tail[:-LIMIT]
    assert note.startswith(NOTE) and total in note and "150,000" in note and all(r in note for r in RULES)
    # 2. the row
    (row,) = cut_rows(run)
    assert set(row) == ROW_KEYS and row["mode"] == "fallback" and row["function"] == "audit" and row["version"] == 1
    assert (row["kept"], row["chars"], row["files"], row["cut"], row["not_received"]) == (LIMIT, len(stored), 0, [], [])
    assert R.check_record("input_cuts.json", [row])[0].family == "run_file.list"
    # 3. the event
    (event,) = cut_events(run)
    assert "v1" in event and total in event and "150,000" in event
    # 4. the chat warning
    (said,) = warnings(run)
    assert said.startswith("Warning:") and "v1" in said and total in said and "150,000" in said
    assert [m["who"] for m in run.chat if m.get("warning")] == ["system"]


# ================================================================================================ D602 (P125, SUT-62)
# The Audit limit follows the room of the models the call may run on. These tests give the run its models by patching llm.call_models
# (the router's plan is tested in test_engine_port.py and test_engine_picks.py; the sizing in test_audit_window.py).
SONNET, CODEX, HAIKU = ("claude", "sonnet"), ("codex", "gpt-5.6-luna"), ("claude", "haiku")
HAIKU_ROOM, SONNET_LIMIT = 453_600, 600_000      # worked by hand in test_audit_window.py: Haiku's room, and the ceiling (Sonnet's room is wider)
TEST_FILE = "test_pulse.py"
PULSE_ITEMS = ["The folder holds the notes.", "The tests pass."]


def windowed(monkeypatch, j2ft, models):
    """The run's Audit call may run on `models` -> the list of the tag fields each question to the plan carried."""
    asked = []
    monkeypatch.setattr(j2ft.llm, "call_models", lambda **fields: asked.append(fields) or models)
    return asked


def prefix_of(run, label=FOLDER_LABEL):
    """The characters of the last Audit prompt up to and including the label line: what `_audit_call` counts as the rest of the prompt, with `rest_chars` as it was before that call."""
    return len(run._seen[-1][2].split(label)[0] + label) + run._rest_before


def pulse_files(total=383_384):
    """The reported build: 14 files, `total` characters in all as the stored text counts them, a 100,000-character document among them."""
    sizes = {f"notes_{n}.md": 9_000 for n in range(1, 9)}
    sizes.update({"pulse_config.py": 20_000, "pulse_core.py": 60_000, "pulse_sources.py": 50_000, "research.md": 100_000,
                  "review.html": 40_000, TEST_FILE: 30_000})
    files = {n: n[0] * c for n, c in sizes.items()}
    rest = total - sum(len(blk(n, t)) for n, t in files.items()) - (len(files) - 1)      # the last note takes what is left of the total
    files["notes_8.md"] = "n" * (len(files["notes_8.md"]) + rest)
    return files


def pulse(run, monkeypatch, files=None):
    return folder(run, files or pulse_files(), monkeypatch, items=PULSE_ITEMS, checks={PULSE_ITEMS[1]: chk("test-passed", [TEST_FILE])})


@pytest.mark.parametrize("models", [[SONNET], [SONNET, CODEX]], ids=["sonnet", "sonnet+codex"])
def test_audit_input_window_a_folder_over_150k_and_under_the_limit_is_received_whole(j2ft, sort_run, monkeypatch, models):
    windowed(monkeypatch, j2ft, models)
    run, plain = sort_run[0](), sort_run[0]()
    stored = pulse(run, monkeypatch)
    folder(plain, small(), monkeypatch)
    assert len(stored) == 383_384 and len(pulse_files()) == 14      # the size and the file count of the report
    fmt, tail = audit(run, monkeypatch)
    assert tail == stored and NOTE not in run._seen[-1][2]      # every file, nothing said about a cut
    assert not warnings(run) and not cut_events(run) and cut_rows(run) is None
    assert "input_cuts" not in run.__dict__
    assert fmt == audit(plain, monkeypatch)[0]


def test_audit_input_window_a_small_window_is_still_cut_with_the_note_at_its_own_limit(j2ft, sort_run, monkeypatch):
    windowed(monkeypatch, j2ft, [HAIKU])
    run = sort_run[0]()
    stored = pulse(run, monkeypatch, pulse_files(total=500_000))      # over Haiku's room of 453,600 less the rest of the prompt
    _, tail = audit(run, monkeypatch)
    limit = HAIKU_ROOM - prefix_of(run)      # the room, less the prompt's own prefix (no call yet: nothing else is measured)
    assert 440_000 < limit < HAIKU_ROOM
    expected, cut, missing = j2ft.J2Run.pack_files(run._out_files(), limit, {TEST_FILE})
    assert tail.endswith(expected) and len(expected) == limit and len(stored) > limit
    note = tail[:-limit]
    assert note.startswith(NOTE) and f"v1 is {len(stored):,} characters and you get at most {limit:,}." in note and "150,000" not in note
    assert all(r in note for r in RULES) and blk(TEST_FILE, "t" * 30_000) in tail      # the charter's test file is received whole
    (row,) = cut_rows(run)
    assert set(row) == ROW_KEYS and row["mode"] == "packed" and row["kept"] == limit and row["chars"] == len(stored)
    assert row["cut"] == cut and row["not_received"] == missing and (cut or missing)
    assert len(row["not_received"]) < len(j2ft.J2Run.pack_files(run._out_files(), LIMIT, {TEST_FILE})[2])      # fewer files lost than at the old limit
    (event,), (said,) = cut_events(run), warnings(run)
    for text in (event, said):
        assert f"{limit:,}" in text and "150,000" not in text
    assert [c.family for c in R.check_record("input_cuts.json", [row])] == ["run_file.list"]


def test_audit_input_window_the_383k_build_fits_haiku_once_the_rest_is_measured(j2ft, sort_run, monkeypatch):
    """The reported build used to be cut on Haiku by a flat 150,000-character reserve; the measured rest of this small project is a few thousand."""
    windowed(monkeypatch, j2ft, [HAIKU])
    run = sort_run[0]()
    stored = pulse(run, monkeypatch)
    _, tail = audit(run, monkeypatch)
    assert tail == stored and cut_rows(run) is None and not warnings(run)


def sent_limit(tail):
    """The limit the Audit prompt says it was cut at: the number in its note (`tail` is what follows the label line)."""
    import re
    return int(re.search(r"you get (?:at most|only the first) ([\d,]+)\.", tail[:600]).group(1).replace(",", ""))


def test_audit_input_window_the_rest_of_the_prompt_is_measured_not_reserved(j2ft, sort_run, monkeypatch):
    """The same 383,384-character build on the same Haiku window: a small brief leaves it whole, a 200,000-character brief (it is in Audit's
    prompt) takes its own characters out of the room. A flat reserve would give both the same limit."""
    windowed(monkeypatch, j2ft, [HAIKU])
    small_run, long_run = sort_run[0](), sort_run[0]()
    stored = pulse(small_run, monkeypatch)
    pulse(long_run, monkeypatch)
    long_run.request = "r" * 200_000
    _, tail = audit(small_run, monkeypatch)
    assert tail == stored and cut_rows(small_run) is None      # a small project gets the room it has
    _, tail = audit(long_run, monkeypatch)
    limit = HAIKU_ROOM - prefix_of(long_run)
    assert limit < 253_600 and len(stored) > limit
    assert tail.endswith(j2ft.J2Run.pack_files(long_run._out_files(), limit, {TEST_FILE})[0]) and sent_limit(tail) == limit
    (row,) = cut_rows(long_run)
    assert row["kept"] == limit and (row["cut"] or row["not_received"])


def logged(run):
    return [json.loads(line) for line in (Path(run.dir) / "calls.jsonl").read_text(encoding="utf-8").splitlines()]


def test_audit_input_window_a_call_records_what_it_sent_besides_its_task_per_function(j2ft, sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, small(), monkeypatch)      # one workflow, W-1
    monkeypatch.setitem(j2ft.NAMES, "W-1", "W-1 Builder")
    assert "rest_chars" not in run.__dict__
    run.call("identity", '{"say": str}', "hello", lambda: '{"say": "x"}')
    last = logged(run)[-1]
    first = len(last["system"]) + len(last["prompt"]) - len("hello")
    assert run.rest_chars == {"identity": first} and first > 1_000      # the role's prompt, the state, the chat
    run.call("W-1", '{"say": str}', "x" * 50_000, lambda: '{"say": "x"}')      # a builder's call: its state is not Audit's
    assert run.rest_chars == {"identity": first}
    run.call("coordination", '{"say": str}', "a longer task " * 100, lambda: '{"say": "x"}')
    last = logged(run)[-1]
    other = len(last["system"]) + len(last["prompt"]) - len("a longer task " * 100)
    assert list(run.rest_chars) == ["identity", "coordination"] and run.rest_chars["coordination"] == other != first      # one measure per function
    run.call("identity", '{"say": str}', "hello again", lambda: '{"say": "x"}')
    assert list(run.rest_chars) == ["coordination", "identity"]      # a function called again keeps one key, now the last
    assert len(run.rest_chars) == 2


def test_audit_input_window_with_no_audit_yet_the_last_calls_measure_is_in_the_rest(j2ft, sort_run, monkeypatch):
    windowed(monkeypatch, j2ft, [HAIKU])
    run = sort_run[0]()
    pulse(run, monkeypatch, pulse_files(total=500_000))
    run.rest_chars = {"identity": 70_000, "coordination": 40_000}      # what the calls sent besides their tasks; the last is coordination's
    _, tail = audit(run, monkeypatch)
    assert sent_limit(tail) == HAIKU_ROOM - 40_000 - len(run._seen[-1][2].split(FOLDER_LABEL)[0] + FOLDER_LABEL)


def test_audit_input_window_audits_own_measure_wins_over_a_later_call_of_another_function(j2ft, sort_run, monkeypatch):
    """Audit's prompt carries Audit's own role prompt and reply format, which no other function's call has: its own last measure is the one."""
    windowed(monkeypatch, j2ft, [HAIKU])
    run = sort_run[0]()
    pulse(run, monkeypatch, pulse_files(total=500_000))
    run.rest_chars = {"audit": 45_000, "identity": 10_000, "coordination": 20_000}      # an Audit ran, then two others
    assert rest_of(run) == 45_000
    _, tail = audit(run, monkeypatch)
    assert sent_limit(tail) == HAIKU_ROOM - 45_000 - len(run._seen[-1][2].split(FOLDER_LABEL)[0] + FOLDER_LABEL)
    run.rest_chars = {"identity": 10_000, "coordination": 20_000}      # no Audit yet: the last call's
    assert rest_of(run) == 20_000


def test_audit_input_window_a_real_audit_call_leaves_its_own_measure_for_the_next(j2ft, sort_run, monkeypatch):
    run = sort_run[0]()
    folder(run, small(), monkeypatch)
    run.call("identity", '{"say": str}', "hello", lambda: '{"say": "x"}')
    audit(run, monkeypatch)
    assert list(run.rest_chars) == ["identity", "audit"]
    row = [r for r in logged(run) if r["fn"] == "audit"][-1]
    assert run.rest_chars["audit"] == len(row["system"]) + len(row["prompt"]) - len(row["prompt"].split("YOUR TURN:\n", 1)[1])
    run.call("identity", '{"say": str}', "hello again", lambda: '{"say": "x"}')
    assert rest_of(run) == run.rest_chars["audit"]      # a later call of another function does not replace Audit's own


# Rows in the shape of real calls.jsonl rows, whose `tokens.input` is the provider's total (cache reads and writes and the CLI's own prompt in it):
# 11,008 prompt characters logged 154,286 input tokens, 22,720 logged 23,697, and a builder's 33,931 logged 947,581. No field says which part is the text.
CACHE_HEAVY_ROWS = [
    {"id": 1, "fn": "identity", "step": 1, "cycle": 0, "model": "claude-sonnet-5-5", "provider": "claude", "usd": 0.31,
     "tokens": {"input": 154_286, "output": 929}, "chars": {"prompt": 11_008, "reply": 1_293}},
    {"id": 2, "fn": "adaptation", "step": 2, "cycle": 0, "model": "claude-sonnet-5-5", "provider": "claude", "usd": 0.09,
     "tokens": {"input": 23_697, "output": 410}, "chars": {"prompt": 22_720, "reply": 900}},
    {"id": 3, "fn": "W-1", "step": 3, "cycle": 0, "model": "claude-sonnet-5-5", "provider": "claude", "usd": 1.2,
     "tokens": {"input": 947_581, "output": 6_000}, "chars": {"prompt": 33_931, "reply": 8_000}, "tools": {"calls": [], "stop": "done"}},
    {"id": 4, "fn": "priority", "step": 4, "cycle": 0, "model": "claude-sonnet-5-5", "provider": "claude", "usd": 0.05,
     "tokens": {"input": 6_117, "output": 300}, "chars": {"prompt": 9_536, "reply": 700}},      # a clean one, 1.56 characters a token: still no density
]


def test_audit_input_window_cache_heavy_rows_do_not_lower_the_limit(j2ft, sort_run, monkeypatch):
    """The ratio of prompt characters to `tokens.input` was 0.3 to 2.6 on real runs and made a 200,000-token window get under the old 150,000
    characters. The call log is not read: with these rows the limit is what it is without them, and never under the floor."""
    windowed(monkeypatch, j2ft, [HAIKU])
    bare, heavy = sort_run[0](), sort_run[0]()
    for run in (bare, heavy):
        pulse(run, monkeypatch)
    heavy.call_log = [dict(r) for r in CACHE_HEAVY_ROWS]
    assert j2ft.J2Run._audit_limit(bare, 20_000) == j2ft.J2Run._audit_limit(heavy, 20_000) == HAIKU_ROOM - 20_000
    for rest in (0, 20_000, 400_000, 2_000_000):
        assert j2ft.J2Run._audit_limit(heavy, rest) >= LIMIT      # the old limit is the floor, whatever the rows say
    _, tail = audit(heavy, monkeypatch)
    assert tail == heavy.sites[-1] and cut_rows(heavy) is None      # the 383,384-character build is received whole, with the rows in the log


def test_audit_input_window_the_window_is_the_providers_own_catalog_first(j2ft, sort_run, monkeypatch):
    class Port(j2ft.llm.ScriptedPort):      # the mock's own port, which also says what a provider's catalog lists
        def window_of(self, provider, model):
            return {("codex", "gpt-5.6-luna"): 100_000}.get((provider, model))      # the table says 258,400
    windowed(monkeypatch, j2ft, [CODEX])
    monkeypatch.setattr(j2ft.llm, "_PORT", Port())
    run = sort_run[0]()
    pulse(run, monkeypatch)
    _, tail = audit(run, monkeypatch)
    assert sent_limit(tail) == 183_600 - prefix_of(run)      # (100,000 - 32,000) * 0.9 * 3.0, less the prompt's prefix
    monkeypatch.setattr(j2ft.llm, "_PORT", None)
    run = sort_run[0]()
    stored = pulse(run, monkeypatch)
    _, tail = audit(run, monkeypatch)
    assert tail == stored      # no catalog: the declared 258,400 holds the whole build


def test_audit_input_window_over_the_ceiling_a_folder_is_cut_at_the_ceiling(j2ft, sort_run, monkeypatch):
    windowed(monkeypatch, j2ft, [SONNET])
    run = sort_run[0]()
    stored = folder(run, {f"f{n}.py": chr(96 + n) * 100_000 for n in range(1, 8)}, monkeypatch)
    assert len(stored) > 700_000
    _, tail = audit(run, monkeypatch)
    note = tail[:-SONNET_LIMIT]
    assert f"you get at most {SONNET_LIMIT:,}." in note and "150,000" not in note
    (row,) = cut_rows(run)
    whole = sum(len(blk(f"f{n}.py", "x" * 100_000)) + 1 for n in range(1, 6))      # five whole files, a sixth cut, the seventh not received
    assert set(row) == ROW_KEYS and row["kept"] == SONNET_LIMIT and row["files"] == 5
    assert [c["file"] for c in row["cut"]] == ["f6.py"] and [m["file"] for m in row["not_received"]] == ["f7.py"]
    assert row["cut"][0]["kept"] == SONNET_LIMIT - whole      # the room left, the newline before it counted in `whole`
    assert "600,000" in cut_events(run)[0] and "600,000" in warnings(run)[0]


def test_audit_input_window_a_document_and_a_changed_folder_get_the_same_limit(j2ft, sort_run, tmp_path, monkeypatch):
    windowed(monkeypatch, j2ft, [SONNET])
    run = document(j2ft, tmp_path, monkeypatch)      # 160,005 characters: over SITE_LIMIT, under the Sonnet limit
    _, tail = audit(run, monkeypatch, DOC_LABEL)
    assert tail == run.sites[-1] and not warnings(run) and cut_rows(run) is None
    run.sites = ["# T\n\n" + "x" * 700_000]      # over the Sonnet limit: the plain cut, at 600,000
    _, tail = audit(run, monkeypatch, DOC_LABEL)
    assert tail.endswith(run.sites[-1][:SONNET_LIMIT]) and len(tail) > SONNET_LIMIT
    assert "v1 is 700,005 characters and you get only the first 600,000." in tail[:-SONNET_LIMIT]
    (row,) = cut_rows(run)
    assert row["mode"] == "fallback" and row["kept"] == SONNET_LIMIT and row["chars"] == 700_005
    assert "600,000" in cut_events(run)[0] and "600,000" in warnings(run)[0] and "150,000" not in warnings(run)[0]
    windowed(monkeypatch, j2ft, [HAIKU])
    changed = changed_folder(sort_run, monkeypatch)      # about 260,000 characters, one file changed on disk
    stored = changed.sites[-1]
    _, tail = audit(changed, monkeypatch)
    assert len(stored) < HAIKU_ROOM - prefix_of(changed) and tail == stored and cut_rows(changed) is None      # under Haiku's limit: whole, though a file changed on disk
    changed.sites = [stored + "\n" + "m" * 250_000]      # over Haiku's limit, and no longer the files' text: the plain cut
    _, tail = audit(changed, monkeypatch)
    limit = HAIKU_ROOM - prefix_of(changed)
    assert tail.endswith(changed.sites[-1][:limit]) and f"you get only the first {limit:,}." in tail[:-limit]
    assert cut_rows(changed)[-1]["mode"] == "fallback" and cut_rows(changed)[-1]["kept"] == limit


def test_audit_input_window_a_text_within_site_limit_never_asks_the_router(j2ft, sort_run, monkeypatch):
    def refuse(**fields):
        raise AssertionError("the plan was asked about a text that fitted before")
    monkeypatch.setattr(j2ft.llm, "call_models", refuse)
    run = sort_run[0]()
    stored = folder(run, small(), monkeypatch)
    _, tail = audit(run, monkeypatch)
    assert tail == stored and cut_rows(run) is None


def test_audit_input_window_asks_for_the_audit_tag(j2ft, sort_run, monkeypatch):
    asked = windowed(monkeypatch, j2ft, [SONNET])
    run = sort_run[0]()
    pulse(run, monkeypatch)
    before = run.calls
    audit(run, monkeypatch)
    assert len(asked) == 1
    assert (asked[0]["function"], asked[0]["purpose"], asked[0]["call_no"]) == ("audit", "agent_turn", before + 1)
    assert run.calls == before + 1      # and it is the number the call itself used


def test_audit_input_window_the_new_limit_is_read_only_by_audit_text(j2ft, tmp_path, monkeypatch):
    import inspect
    import re
    source = inspect.getsource(j2ft.J2Run)
    assert len(re.findall(r"def _audit_limit\(", source)) == 1 and len(re.findall(r"self\._audit_limit\(", source)) == 1
    assert j2ft.SITE_LIMIT == LIMIT
    windowed(monkeypatch, j2ft, [SONNET])      # a page audit is not widened by a model with the room
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-100003-0c0c")
    run._apply_output("website")
    run.goal = {"statement": "x", "done_when": list(ITEMS)}
    run.sites = ["<html><body>" + "<p>some words of a page</p>\n" * 6_000 + "</body></html>"]
    run._audit_site(run.sites[-1], run.goal["done_when"])
    assert warnings(run) == [f"Warning: site v1 is {len(run.sites[-1]):,} characters. Audit sees only the first 150,000, so findings "
                             "about the end of the file may be wrong."]


# mutation: walk into PRODUCT_FILES_SKIP again -> red
def test_installed_packages_are_one_line_and_never_read(j2ft, tmp_path):
    """D772: run j2-20261220-145833-b360 installed Chart.js, and each Audit call was sent 600,000 characters, nearly all of them node_modules."""
    from types import SimpleNamespace
    for name, text in (("index.html", "<p>ours</p>"), ("vendor/chart.js", "bundled"), ("node_modules/chart.js/dist/chart.js", "theirs"), ("node_modules/a/b.js", "theirs"),
                       ("tools/venv/pyvenv.cfg", "theirs"), ("tools/venv/x.py", "theirs"), ("env/settings.py", "our settings"), (".cache/y", "hidden")):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text, encoding="utf-8")
    files = j2ft.J2Run._out_files(SimpleNamespace(_out_dir=lambda: str(tmp_path)))
    text = "\n".join(b for _, b, _ in files)
    assert "ours" in text and "bundled" in text and "theirs" not in text and "hidden" not in text
    assert "--- node_modules --- (a folder of installed packages" in text and text.count("installed packages") == 2
    assert "our settings" in text, "a folder of the product that is only called env is the team's own"
    assert [x.split(" (")[0].replace("\\", "/") for x in j2ft.product_files(str(tmp_path))[0]] == ["index.html", "env/settings.py", "vendor/chart.js"], "the same in the listing the planner gets"
