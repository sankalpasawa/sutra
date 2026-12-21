"""D477 (P59): a check that did not run is not a failed build.

Code runs each done-when item's check after Audit passes the item. A check that did not run (no sandbox command, packages not
installed, no browser, no test runner) keeps its cause in the audit's `mechanical.not_run`, is labelled by it ("could not be
checked: ..." when the machine stopped it, "check could not run because ..." when the build did), and only a build-class one is
sent to Adaptation or counts as a repeat failure. A check that ran and failed is as before.

Every run here is made up in a pytest temp folder with the mock model. The test rerun is replaced on the engine module, or the
environment plan is (no requirements.txt is written); the one test that calls `_env_install` replaces both `plan` and `install`.
No network, no real install, no browser, no real send (the mock recorder only).
"""
import itertools
import json
import os
import sys
from pathlib import Path

import pytest
from test_engine_patches import FT, j2, j2ft, make_run, mock_mode, passing_rows, site_run, sort_run  # noqa: F401  (fixtures)
from test_run_blockers import (FILE, PAGE, REQS, T, TEST, add_row, audit_passes, checked_run, chk, doc_run, folder_run,  # noqa: F401
                               receipts, spec_doc)  # noqa: F401  (spec_doc: the fixture doc_run stands on)

from sutra_app.library.records import check_record

NOT_RERUN = "J2_SANDBOX_CMD is not set, so the test was not rerun"
MACHINE = "could not be checked: no sandbox command is set on this computer"
BAD_LINES = "check could not run because its requirements.txt has lines that cannot be installed"
BAD_PIN = "check could not run because its requirements.txt names a package or version that does not exist or cannot be installed with the others"
# What a real pip printed (pip 24.0, the pip of a venv made by Python 3.11, which is how the engine makes an environment), captured
# once with `pip install --dry-run` outside the repo and outside any test, and cut to the lines that matter. No test runs pip.
# The fixed texts are pip 24.0's; the owner checked the same cases on pip 26.2.2 (the same markers).
PIP_NO_VERSION = ("", "ERROR: Ignored the following yanked versions: 2.32.0, 2.32.1\n"      # requests==99.0 (the line listing every version is cut)
                      "ERROR: No matching distribution found for requests==99.0\n")
PIP_NO_NAME = ("", "ERROR: Could not find a version that satisfies the requirement no-such-package-zz9-sutra-test==1.0 (from versions: none)\n"
                   "ERROR: No matching distribution found for no-such-package-zz9-sutra-test==1.0\n")
PIP_CONFLICT = ("\nThe conflict is caused by:\n    The user requested urllib3==1.21\n    requests 2.31.0 depends on urllib3<3 and >=1.21.1\n",
                "ERROR: Cannot install requests==2.31.0 and urllib3==1.21 because these package versions have conflicting dependencies.\n"
                "ERROR: ResolutionImpossible: for help visit https://pip.pypa.io/en/latest/topics/dependency-resolution/#dealing-with-dependency-conflicts\n")
PIP_NO_NETWORK = ("Looking in indexes: http://127.0.0.1:9/simple\n",      # an index at a dead local address: nothing left the machine
                  "WARNING: Retrying (Retry(total=0, connect=None, read=None, redirect=None, status=None)) after connection broken by "
                  "'NewConnectionError('<pip._vendor.urllib3.connection.HTTPConnection object at 0x10bced8d0>: Failed to establish a new "
                  "connection: [Errno 61] Connection refused')': /simple/requests/\n"
                  "ERROR: Could not find a version that satisfies the requirement requests==2.31.0 (from versions: none)\n"
                  "ERROR: No matching distribution found for requests==2.31.0\n")
PIP_UNKNOWN = ("", "ERROR: Invalid requirement: '/no-such-folder-sutra-test'\n"
                   "Hint: It looks like a path. File '/no-such-folder-sutra-test' does not exist.\n")
ITEM_LINE = f"done-when item 2: {TEST} ({MACHINE})"
FAILS = "import sys\nsys.exit(1)\n"
HASH = "ab" * 32


class Stop(Exception):
    """Ends Adaptation's turn right after its proposal call."""


def boom(fn, *a, **k):
    raise AssertionError(f"a model call was made: {fn}")


def stop_rerun(monkeypatch, j2ft, code="no_sandbox_command"):
    """The test rerun does not run: it gives `pass: None` with this cause code (None: a result without one)."""
    monkeypatch.setattr(j2ft, "sandbox_rerun", lambda *a, **k: {"pass": None, "exit": None, "evidence": NOT_RERUN,
                                                               **({"not_run": code} if code else {})})


def fake_plan(monkeypatch, j2ft, tmp_path, bad=(), problem=""):
    """A made-up environment plan that is not ready (no requirements.txt is written, nothing is probed or installed)."""
    plan = {"hash": HASH, "packages": ["requests==99.0"], "bad": list(bad), "ready": False, "requirements": str(tmp_path / "requirements.txt"),
            "dir": str(tmp_path / "env"), "base": {"python": "python3", "python_version": "3.12.0", "base": str(tmp_path)},
            "problem": problem or ("requirements.txt has lines code will not install: " + "; ".join(bad) if bad else "")}
    monkeypatch.setattr(j2ft.j2_runenv, "plan", lambda folder: dict(plan))
    # P159 (D636) reruns a test whose imports all resolve without the packages; the test here needs the package that is not installed
    monkeypatch.setattr(j2ft.j2_runenv, "missing_imports", lambda python, script, timeout=60: ["requests"])
    return plan


def install_row(run, sha=HASH, **k):
    """A made-up env_install row in the run's own receipts.jsonl."""
    with open(Path(run.dir) / "receipts.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps({"type": "env_install", "workflow": "W-1", "requirements_sha256": sha, "packages": ["requests==99.0"],
                            "evidence": "installing the packages exited 1 (x)", **k}) + "\n")


def audit(run, monkeypatch, conds=()):
    """Audit's own turn (every item passed by Audit, then code's gate): the audit it leaves."""
    run.cycle = max(run.cycle, 1)
    audit_passes(run, monkeypatch, conds)
    return run.audits[-1]


def row(a, text=TEST):
    return next(r for r in a["results"] if r["criterion"] == text)


def cond_audit(run, monkeypatch):
    """The folder's condition C2 (its charter names the test) as code checks it, then Audit's turn with it."""
    run.goal["test"] = "test_sort_files.py"
    conds = [c for c in run._conditions("") if c["id"] == "C2"]
    assert len(conds) == 1 and conds[0]["check"] == "test-passed", conds
    return conds[0], audit(run, monkeypatch, conds)


def limit(run):
    """The limit message: (the "Still not right" list, the options, the items "Leave out" would drop)."""
    run._identity_limit({"reason": "x"})
    text = next(m["text"] for m in reversed(run.chat) if "Still not right" in m["text"])
    lines = text[text.index("Still not right"):].splitlines()
    listed = lines[:1] + list(itertools.takewhile(lambda x: x.startswith(("- ", "Some parts")), lines[1:]))      # the header, the list, its closing lines
    return "\n".join(listed), run.paused["questions"][0]["options"], run.paused["handoff"].get("drop_texts") or []


def adaptation(run, monkeypatch, h=None):
    """Adaptation's turn in mock mode up to its proposal: (OPEN AUDIT FINDINGS as the prompt holds them, the mock's workflows)."""
    real, got = run.call, []

    def call(fn, fmt, task, mock, *a, **k):
        got.append((task, real(fn, fmt, task, mock, *a, **k)))
        raise Stop
    monkeypatch.setattr(run, "call", call)
    run.cycle = max(run.cycle, 2)
    with pytest.raises(Stop):
        run._turn_adaptation(h or {"kind": "propose", "why": "x"})
    monkeypatch.setattr(run, "call", real)
    task, reply = got[0]
    return json.loads(task.split("OPEN AUDIT FINDINGS: ")[1].split("\nHELD WORK: ")[0]), reply.get("workflows") or []


def summary(run):
    """summary.json of a made-up run (its made-up workflows get the two counters the summary reads)."""
    for w in run.workflows:
        w.setdefault("calls_used", 0)
        w.setdefault("retries_used", 0)
    run._write_summary()
    return json.loads((Path(run.dir) / "summary.json").read_text())


def mixed(folder_run, j2ft, monkeypatch):
    """Item 1 really fails (its file is gone) and item 2's test could not be rerun."""
    run = folder_run()
    os.remove(Path(run._out_dir()) / "sort_files.py")
    stop_rerun(monkeypatch, j2ft)
    audit(run, monkeypatch)
    return run


# ---------------------------------------------------------------------------------------------- the gate and the cause (FR-1 to FR-5)
def test_the_gate_row_says_could_not_run_and_the_audit_keeps_the_cause(folder_run, j2ft, monkeypatch):
    """AC-1."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    a = audit(run, monkeypatch)
    r = row(a)
    assert (r["verdict"], r["pass"]) == ("BLOCKED_BY_EVIDENCE", False) and row(a, FILE)["pass"] is True
    assert r["note"].startswith(f"Code could not run this item's check (test-passed): {NOT_RERUN}. (Audit's own note: "), r["note"]
    assert a["mechanical"] == {"not_run": {r["id"]: {"cause": "no_sandbox_command"}}}
    assert json.loads((Path(run.dir) / "audits.json").read_text())[-1]["mechanical"] == a["mechanical"]


def test_a_result_without_a_cause_and_an_unknown_saved_code_read_as_check_error(folder_run, j2ft, monkeypatch):
    """AC-13."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft, code=None)
    a = audit(run, monkeypatch)
    r = row(a)
    words = "could not be checked: code could not run the check"
    assert a["mechanical"]["not_run"] == {r["id"]: {"cause": "check_error"}}
    assert j2ft.not_run(a, r) == {"cause": "check_error", "class": "machine", "status": words}
    later = {**a, "mechanical": {"not_run": {r["id"]: {"cause": "a_code_of_a_later_version"}}}}
    assert j2ft.not_run(later, r)["status"] == words and j2ft.unchecked(later, r)
    for mech in (None, {}, {"not_run": None}, {"not_run": []}, {"not_run": {r["id"]: "x"}}, {"not_run": {r["id"]: {"cause": ["x"]}}}):
        got = j2ft.not_run({**a, "mechanical": mech}, r)      # an odd shape never raises
        assert got is None or got["cause"] == "check_error", (mech, got)
    assert j2ft.not_run(a, {**r, "pass": True}) is None      # an entry for a row that passes is ignored
    assert j2ft.not_run({k: v for k, v in a.items() if k != "mechanical"}, r) is None


@pytest.mark.parametrize("case,cause", [("no-sandbox-command", "no_sandbox_command"), ("could-not-start", "could_not_start"),
                                        ("no-test-runner", "no_test_runner"), ("tap-targets", "no_browser")])      # D785: the render-check case retired: no output offers render-check, its runner went
def test_each_producer_names_its_cause(folder_run, site_run, j2, j2ft, monkeypatch, case, cause):
    """AC-12: the real producers, with no stand-in for the rerun."""
    if case in ("render-check", "tap-targets"):
        run = site_run
        run.goal = {"statement": "x", "done_when": [T], "charter_items": [T], "item_checks": {
            T: chk("render-check") if case == "render-check" else chk("tap-targets", "#menu")}}
        os.makedirs(Path(run.dir) / "site", exist_ok=True)
        (Path(run.dir) / "site" / "index.html").write_text(PAGE)
        monkeypatch.setattr(j2.j2_check, "tap_targets", lambda *a, **k: {"available": False, "note": "no browser"})
        mech = {"available": False, "note": "no browser"} if case == "render-check" else j2.j2_check.check(PAGE)
        rows = passing_rows([T])
        run._item_check_gate(rows, PAGE, mech)
        r, entries = rows[0], mech.get("not_run")
    else:
        run = folder_run()
        if case == "no-sandbox-command":
            monkeypatch.setenv("J2_SANDBOX", "1")
            monkeypatch.setattr(j2ft.llm, "sandbox_cmd", lambda: "")
        elif case == "could-not-start":
            def no_start(*a, **k):
                raise OSError("no such program")
            monkeypatch.setattr(j2ft.subprocess, "run", no_start)
        else:
            run.out = {**run.out, "test_runner": None}
        a = audit(run, monkeypatch)
        r, entries = row(a), a["mechanical"].get("not_run")
    assert (r["verdict"], r["pass"]) == ("BLOCKED_BY_EVIDENCE", False) and r["note"].startswith("Code could not run this item's check ("), r
    assert entries == {r["id"]: {"cause": cause}}


@pytest.mark.parametrize("case,entry", [("failed", {"cause": "env_install_failed", "exit": 1}), ("bad-line", {"cause": "env_bad_lines"}),
                                        ("no-python", {"cause": "env_no_python"}), ("stopped", {"cause": "env_install_stopped"}),
                                        ("no-receipt", {"cause": "env_not_installed"})])
def test_the_environment_causes(folder_run, j2ft, monkeypatch, tmp_path, case, entry):
    """AC-7, AC-8: the cause is read from the plan's fields and the latest env_install row for the plan's hash."""
    run = folder_run()
    fake_plan(monkeypatch, j2ft, tmp_path, bad=["requests>=2"] if case == "bad-line" else (),
              problem="no Python 3.12 was found on this computer" if case == "no-python" else "")
    if case == "failed":
        install_row(run, ok=False, exit=2)
        install_row(run, ok=False, exit=1)      # the latest row counts
    if case == "stopped":
        install_row(run, ok=False, exit=1)
        install_row(run, ok=False, exit=None)
    if case != "bad-line":
        install_row(run, sha="cd" * 32, ok=False, exit=9)      # another file's install says nothing about this one
    a = audit(run, monkeypatch)
    r = row(a)
    assert r["note"].startswith("Code could not run this item's check (test-passed): the test was not rerun: its packages are not installed"), r
    assert a["mechanical"]["not_run"] == {r["id"]: entry}
    assert j2ft.not_run(a, r)["class"] == ("build" if case == "bad-line" else "machine")
    assert not (Path(run._out_dir()) / "requirements.txt").exists()


@pytest.mark.parametrize("printed,cause", [(PIP_NO_VERSION, "env_bad_pin"), (PIP_NO_NAME, "env_bad_pin"), (PIP_CONFLICT, "env_bad_pin"),
                                           (PIP_NO_NETWORK, "env_install_failed"), (PIP_UNKNOWN, "env_install_failed")],
                         ids=["no-such-version", "no-such-package", "version-conflict", "no-network", "unknown-output"])
def test_a_pin_that_does_not_exist_is_a_build_fault(folder_run, j2ft, monkeypatch, tmp_path, printed, cause):
    """AC-27: a failed install is classed once, where pip's output is in hand, and the receipt keeps the answer as a field. A sign
    of a network problem makes it the machine's, whatever else pip printed."""
    stdout, stderr = printed
    run = folder_run()
    fake_plan(monkeypatch, j2ft, tmp_path)
    started = []

    def install(p, timeout, sandbox=None, env=None):      # a made-up failed install: no pip, no network
        started.append(p["hash"])
        return {"ok": False, "exit": 1, "stdout": stdout, "stderr": stderr, "command": ["python", "-m", "pip"], "sandbox": None, "seconds": 0.1,
                "evidence": f"installing the packages exited 1 ({stderr.splitlines()[-1]})"}
    monkeypatch.setattr(j2ft.j2_runenv, "install", install)
    told = run._env_install(run.workflows[0], run._out_dir())
    rows = [json.loads(x) for x in (Path(run.dir) / "receipts.jsonl").read_text().splitlines()]
    assert started == [HASH] and "Fix requirements.txt" in told and [x["type"] for x in rows] == ["env_install"]
    assert rows[0]["exit"] == 1 and rows[0]["stderr"] == stderr and rows[0].get("bad_pin") is (True if cause == "env_bad_pin" else None), rows
    a = audit(run, monkeypatch)
    r = row(a)
    findings, plan = adaptation(run, monkeypatch)
    text, _, drop = limit(run)
    if cause == "env_bad_pin":
        assert a["mechanical"]["not_run"] == {r["id"]: {"cause": "env_bad_pin"}} and j2ft.not_run(a, r)["class"] == "build"
        assert [f["id"] for f in findings] == [r["id"]] and findings[0]["note"].startswith("Code could not run this item's check (test-passed)")
        assert [w["fixes"] for w in plan] == [[r["id"]]] and f"({BAD_PIN})" in text and drop == [TEST]
        assert j2ft.failure_signature(a) == [f"{TEST}|env_bad_pin"]
    else:
        assert a["mechanical"]["not_run"] == {r["id"]: {"cause": "env_install_failed", "exit": 1}} and j2ft.unchecked(a, r)
        assert findings == [] and plan == [] and "(could not be checked: install failed (exit 1))" in text and drop == []
        assert j2ft.failure_signature(a) == []


# ---------------------------------------------------------------------------------------------- the labels (FR-8 to FR-14)
def test_the_limit_question_labels_a_machine_class_item(folder_run, j2ft, monkeypatch):
    """AC-2: one item really fails, one could not be checked."""
    run = mixed(folder_run, j2ft, monkeypatch)
    text, opts, drop = limit(run)
    lines = text.splitlines()
    assert lines[0] == "Still not right (2: 1 built but failing, 1 could not be checked):", lines
    assert lines[1].startswith("- item 1 ") and lines[1].endswith("(built but failing)") and lines[2].startswith("- item 2 ") and lines[2].endswith(f"({MACHINE})")
    assert lines[3] == "Some parts could not be checked on this computer, so they are not confirmed." and len(lines) == 4
    leave = [o for o in opts if o.startswith("Leave out")]
    assert drop == [FILE] and len(leave) == 1 and "item 2" not in leave[0].split(":")[0] and "stays as it is, still not checked." in leave[0], opts
    assert j2ft.still(MACHINE) == "still not checked"


def test_the_limit_question_labels_a_build_class_item(folder_run, j2ft, monkeypatch, tmp_path):
    """AC-8: the build stopped the check, so the item stays a thing to fix or to leave out."""
    run = folder_run()
    os.remove(Path(run._out_dir()) / "sort_files.py")
    fake_plan(monkeypatch, j2ft, tmp_path, bad=["requests>=2"])
    audit(run, monkeypatch)
    text, opts, drop = limit(run)
    lines = text.splitlines()
    assert lines[0] == "Still not right (2: 1 built but failing, 1 check could not run):", lines
    assert lines[2].startswith("- item 2 ") and lines[2].endswith(f"({BAD_LINES})") and len(lines) == 3      # no closing line about this computer
    assert drop == [FILE, TEST] and j2ft.still(BAD_LINES) == "its check still could not run", opts


def test_the_document_summary_lists_it_apart(j2ft):
    """AC-20."""
    a = {"results": [{"id": "F-1", "criterion": "A", "pass": False, "verdict": "BLOCKED_BY_EVIDENCE"},
                     {"id": "F-2", "criterion": "B", "pass": False, "verdict": "BLOCKED_BY_EVIDENCE"},
                     {"id": "F-3", "criterion": "C", "pass": True, "verdict": "PASS"}],
         "rubric": [], "conditions": [], "mechanical": {"not_run": {"F-2": {"cause": "check_error"}}}}
    said = j2ft.check_summary(a, "the PRD")
    assert said.startswith("Check results for the PRD: 1 of 3 checklist items pass") and said.endswith(" Still failing: A. Could not be checked: B."), said


@pytest.mark.parametrize("case", ["item", "condition", "page"])
def test_workable_lines_and_the_function_registry_agree(folder_run, j2ft, monkeypatch, case):
    """AC-21: the line carries the status; the registry's copy gives the same lines."""
    from sutra_app.engine.fnodes.registry import workable_problems
    monkeypatch.setattr(sys.modules[j2ft.__name__.rpartition(".")[0]], "j2", j2ft)      # the registry asks the package's j2: this module's copy
    if case == "page":
        a = {"output": "website", "version": 1, "rubric": [], "conditions": [],
             "results": [{**passing_rows([TEST])[0], "verdict": "BLOCKED_BY_EVIDENCE", "pass": False}],
             "mechanical": {"available": False, "note": "no Chrome", "not_run": {"F-1": {"cause": "no_browser"}}}}
        lines = [f"done-when item 1: {TEST} (could not be checked: the browser check did not run on this computer)",
                 "render check didn't run, so JS errors, overflow and forms are unverified: no Chrome"]
    else:
        run = folder_run()
        stop_rerun(monkeypatch, j2ft)
        if case == "condition":
            c, a = cond_audit(run, monkeypatch)
            lines = [ITEM_LINE, f"necessary condition C2 not met: {c['text']} ({MACHINE})"]
        else:
            a, lines = audit(run, monkeypatch), [ITEM_LINE]
    assert j2ft.workable(a) == lines and workable_problems(a) == lines
    assert j2ft.workable(a, machine=False) == []      # what the machine stopped is left out on request


def test_the_saved_audits_are_valid_records_and_an_old_audit_reads_as_before(folder_run, j2ft, monkeypatch, tmp_path):
    """AC-18: the library is unchanged and accepts the key; an audit without it reads as it always did."""
    def saved(run):
        got = json.loads((Path(run.dir) / "audits.json").read_text())
        check_record("audits.json", got)
        return got[-1]
    old = folder_run(test=FAILS)
    audit(old, monkeypatch)
    assert "not_run" not in saved(old)["mechanical"] and limit(old)[0].splitlines()[1].endswith("(built but failing)")
    failed = folder_run()
    fake_plan(monkeypatch, j2ft, tmp_path)
    install_row(failed, ok=False, exit=1)
    audit(failed, monkeypatch)
    assert saved(failed)["mechanical"]["not_run"] == {"F-2": {"cause": "env_install_failed", "exit": 1}}
    stop_rerun(monkeypatch, j2ft)
    plain = folder_run()
    audit(plain, monkeypatch)
    assert saved(plain)["mechanical"]["not_run"] == {"F-2": {"cause": "no_sandbox_command"}}
    with_cond = folder_run()
    cond_audit(with_cond, monkeypatch)
    assert set(saved(with_cond)["mechanical"]["not_run"]) == {"F-2", "C2"}


# ---------------------------------------------------------------------------------------------- the folder condition (FR-25, FR-26)
def test_the_folder_condition_keeps_its_cause_in_mechanical(folder_run, j2ft, monkeypatch):
    """AC-14: the condition itself is as before; its cause is in the audit, and the list reads it."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    c, a = cond_audit(run, monkeypatch)
    assert c["met"] is False and c["evidence"] == NOT_RERUN and set(c) <= {"id", "text", "check", "met", "evidence", "severity", "from_charter"}, c
    assert a["mechanical"]["not_run"] == {"F-2": {"cause": "no_sandbox_command"}, "C2": {"cause": "no_sandbox_command"}}
    assert set(next(x for x in json.loads((Path(run.dir) / "conditions.json").read_text()) if x["id"] == "C2")) == set(c)
    assert not run.__dict__.get("cond_not_run")      # taken off the run object by Audit's turn
    text, _, drop = limit(run)
    assert f"- {c['text']} ({MACHINE})" in text.splitlines() and drop == []


def test_the_folder_condition_in_the_flow(folder_run, j2ft, monkeypatch, tmp_path):
    """AC-14: a machine-class condition is no finding and no repeat failure; a build-class one is both, by its cause code."""
    built = folder_run()
    fake_plan(monkeypatch, j2ft, tmp_path, bad=["requests>=2"])
    c, a = cond_audit(built, monkeypatch)
    assert c["evidence"].startswith("the test was not rerun: its packages are not installed") and a["mechanical"]["not_run"]["C2"] == {"cause": "env_bad_lines"}
    assert j2ft.failure_signature(a) == [f"{TEST}|env_bad_lines", "C2|env_bad_lines"]
    findings, _ = adaptation(built, monkeypatch)
    assert [(f["id"], f["verdict"], f["note"]) for f in findings if f["id"] == "C2"] == [("C2", "NOT_MET", c["evidence"])]
    assert f"- {c['text']} ({BAD_LINES})" in limit(built)[0].splitlines()
    stop_rerun(monkeypatch, j2ft)
    run = folder_run()
    c, a = cond_audit(run, monkeypatch)
    assert j2ft.failure_signature(a) == []
    assert adaptation(run, monkeypatch)[0] == []


def test_a_condition_whose_rerun_ran_is_unchanged(folder_run, j2ft, monkeypatch):
    """AC-15 (a guard: green before and after)."""
    run = folder_run(test=FAILS)
    c, a = cond_audit(run, monkeypatch)
    assert c["met"] is False and c["evidence"].startswith("code reran the test itself, on a copy of the folder, not the builder's own run: "), c
    assert "not_run" not in a["mechanical"] and f"C2|{c['evidence']}" in j2ft.failure_signature(a)
    assert f"necessary condition C2 not met: {c['text']} ({c['evidence']})" in j2ft.workable(a)
    assert [f["verdict"] for f in adaptation(run, monkeypatch)[0] if f["id"] == "C2"] == ["NOT_MET"]


# ---------------------------------------------------------------------------------------------- the flow (FR-6, FR-15 to FR-23)
def test_adaptation_is_not_asked_to_fix_a_machine_class_item(folder_run, j2ft, monkeypatch, tmp_path):
    """AC-3, AC-7, AC-8: Identity still reads every row; Adaptation gets what the build can fix."""
    for bad, ids in (((), []), (["requests>=2"], ["F-2"])):      # a failed install (the machine's), a line code will not install (the build's)
        run = folder_run()
        fake_plan(monkeypatch, j2ft, tmp_path, bad=bad)
        install_row(run, ok=False, exit=1)
        audit(run, monkeypatch)
        findings, plan = adaptation(run, monkeypatch)
        assert [f["id"] for f in findings] == ids and [w["fixes"] for w in plan] == [[i] for i in ids], (bad, findings, plan)
        assert all(f["note"].startswith("Code could not run this item's check (test-passed): ") for f in findings)
    run = mixed(folder_run, j2ft, monkeypatch)
    assert next(f for f in run._findings(run.audits[-1]) if f["criterion"] == TEST)["note"].startswith("Code could not run this item's check")
    run._identity_audit({})      # the mock Identity sends it back to Adaptation
    h = run.handoff
    assert h["kind"] == "propose" and FILE in h["why"].split("Not workable yet: ")[1] and TEST not in h["why"].split("Not workable yet: ")[1], h
    findings, plan = adaptation(run, monkeypatch, h)
    assert [f["id"] for f in findings] == ["F-1"] and [w["fixes"] for w in plan] == [["F-1"]], (findings, plan)


@pytest.mark.parametrize("kind", ["machine", "build"])
def test_the_signature_and_the_repeat_question(folder_run, j2ft, monkeypatch, tmp_path, kind):
    """AC-4: what the machine stopped is never the same failure twice; what the build stopped is, by its cause code."""
    run = folder_run()
    if kind == "machine":
        stop_rerun(monkeypatch, j2ft)
    else:
        fake_plan(monkeypatch, j2ft, tmp_path, bad=["requests>=2"])
    sigs = [j2ft.failure_signature(audit(run, monkeypatch)) for _ in range(2)]
    assert sigs == ([[], []] if kind == "machine" else [[f"{TEST}|env_bad_lines"]] * 2)
    run._identity_audit({})
    asked = [e for e in run.events if e["type"] == "limit" and "The same failure came back twice" in json.dumps(e)]
    assert len(asked) == (0 if kind == "machine" else 1), run.events[-3:]
    assert bool(run.paused) is (kind == "build")


def test_no_lesson_from_a_check_that_did_not_run(folder_run, j2ft, monkeypatch):
    """AC-5: an item whose check could not run and passes later was never fixed."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    prev = audit(run, monkeypatch)
    cur = {**prev, "version": prev["version"] + 1, "mechanical": {}, "results": [{**r, "verdict": "PASS", "pass": True} for r in prev["results"]]}
    run.workflows.append({"id": "W-2", "name": "Fix", "purpose": "p", "completion_check": "c", "status": "done", "version": cur["version"], "cycle": 2})
    calls = []
    monkeypatch.setattr(run, "call", lambda *a, **k: calls.append(a) or {})
    run._learn(prev, cur)
    assert calls == []
    run._learn({**prev, "mechanical": {}}, cur)      # the same row without its cause is a fix that worked: the test can fail
    assert len(calls) == 1 and TEST in calls[0][2]


def test_an_open_build_class_item_never_reaches_the_machine_only_ending(folder_run, j2ft, monkeypatch, tmp_path):
    """The ending needs every open line to be the machine's: one build-class line, alone or beside a machine-class one, goes back
    to Adaptation instead (the mock Identity sends it there)."""
    for beside in (False, True):
        run = folder_run()
        fake_plan(monkeypatch, j2ft, tmp_path, bad=["requests>=2"])
        a = audit(run, monkeypatch)
        assert j2ft.not_run(a, row(a))["class"] == "build"
        if beside:      # one more row, which the machine stopped
            a["results"].append({**row(a), "id": "F-9", "criterion": "Another test passes when code runs it."})
            a["mechanical"]["not_run"]["F-9"] = {"cause": "no_sandbox_command"}
        assert len(run._unchecked()) == (1 if beside else 0)
        run._identity_audit({})
        assert run.handoff["kind"] == "propose" and TEST in run.handoff["why"].split("Not workable yet: ")[1], run.handoff
        assert not getattr(run, "outcome", None), run.outcome
        assert not any("could not be checked on this computer, so no fix round" in m["text"] for m in run.chat)


def test_a_blocked_item_beside_an_unchecked_one_still_gets_the_ending_and_is_named(folder_run, j2ft, monkeypatch):
    """Review R1-4a, R1-6: blocked items are set aside before "every open line is the machine's"; the message names both."""
    run = folder_run()
    os.remove(Path(run._out_dir()) / "sort_files.py")      # item 1 really fails, and its builder set it blocked
    run.workflows[0]["item_status"][FILE] = {"status": "blocked", "reason": "the mailbox key"}
    stop_rerun(monkeypatch, j2ft)
    audit(run, monkeypatch)
    assert run._blocked_items() == [FILE] and run._unchecked() == [ITEM_LINE]
    monkeypatch.setattr(run, "call", boom)
    run._identity_audit({})
    assert run.outcome.startswith("Done with open items") and "blocked: needs the mailbox key" in run.outcome and ITEM_LINE in run.outcome
    told = next(m["text"] for m in reversed(run.chat) if "Not checked on this computer: " in m["text"])
    assert f"{TEST} ({MACHINE})" in told and "blocked: needs the mailbox key" in told, told      # the chat words "done-when item" its own way


def test_an_item_both_blocked_and_unchecked_does_not_hold_the_real_run_back(folder_run, j2ft, monkeypatch):
    """Review R1-1: item 1 is blocked by its builder, passed by Audit, and its check did not run; item 2 passes; W-2's real run
    has not run. As before this change, the real run starts and the run ends, with no fix round."""
    run = checked_run(folder_run)
    run.goal["item_checks"][FILE] = chk("test-passed", "test_sort_files.py")
    run.workflows[0]["item_status"][FILE] = {"status": "blocked", "reason": "the mailbox key"}
    n = []

    def rerun(*a, **k):      # the first rerun (item 1's) does not run, the second (item 2's) passes
        n.append(1)
        return {"pass": None, "exit": None, "evidence": "x", "not_run": "no_sandbox_command"} if len(n) == 1 else \
            {"pass": True, "exit": 0, "evidence": "ok"}
    monkeypatch.setattr(j2ft, "sandbox_rerun", rerun)
    a = audit(run, monkeypatch)
    assert j2ft.unchecked(a, row(a, FILE)) and row(a)["pass"] and run._blocked_items() == [FILE] and run._unchecked() == []
    calls, real = [], run.call
    monkeypatch.setattr(run, "call", lambda fn, *x, **k: calls.append(fn) or real(fn, *x, **k))
    run._identity_audit({})
    assert "adaptation" not in calls and run.turn != "adaptation" and len(receipts(run)) == 1, (calls, run.turn)
    assert run.outcome.startswith("Done with open items") and "blocked: needs the mailbox key" in run.outcome, run.outcome


def test_two_empty_signatures_are_not_the_same_failure(folder_run, j2ft, monkeypatch):
    """Review R1-4b (FR-16): one item not built and one the machine stopped, audited twice: both signatures are empty, so the
    repeat question is not asked and the unbuilt item goes back to Adaptation."""
    run = folder_run()
    run.workflows[0]["item_status"][FILE] = {"status": "not_built", "reason": "ran out of turns"}
    stop_rerun(monkeypatch, j2ft)
    assert [j2ft.failure_signature(audit(run, monkeypatch)) for _ in range(2)] == [[], []]
    run._identity_audit({})
    assert not run.paused and [e for e in run.events if e["type"] == "limit"] == [] and run.handoff["kind"] == "propose", run.paused


def test_an_entry_left_by_an_earlier_check_does_not_label_a_rerun_that_ran(folder_run, j2ft, monkeypatch):
    """Review R1-5: a condition check outside an Audit turn leaves its cause on the run object; a later rerun that ran and failed
    clears it, so the audit has no entry."""
    run = folder_run(test=FAILS)
    run.goal["test"] = "test_sort_files.py"
    real = j2ft.sandbox_rerun
    stop_rerun(monkeypatch, j2ft)
    run._conditions("")
    assert run.__dict__.get("cond_not_run") == {"C2": {"cause": "no_sandbox_command"}}
    monkeypatch.setattr(j2ft, "sandbox_rerun", real)
    c, a = cond_audit(run, monkeypatch)
    assert c["met"] is False and "not_run" not in a["mechanical"] and not run.__dict__.get("cond_not_run"), a["mechanical"]


def test_work_that_is_still_to_be_built_reads_not_built_before_not_checked(folder_run, j2ft, monkeypatch):
    """Review R1-5 (FR-8's order): an item with funded work waiting says "not built", whatever its last check did."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    audit(run, monkeypatch)
    assert run._item_status(TEST, ITEM_LINE) == MACHINE
    run.workflows[0].update(covers=[1], covers_text=[FILE])      # no finished work covers the test's item now
    run.workflows.append({**run.workflows[0], "id": "W-3", "status": "registered", "covers_text": [TEST], "covers": [2]})
    assert run._item_status(TEST, ITEM_LINE) == "not built"


def test_a_run_with_only_unchecked_items_ends_with_them_named(folder_run, j2ft, monkeypatch):
    """AC-6: no fix round, no question, no real run; the outcome names the item with its status."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    audit(run, monkeypatch)
    monkeypatch.setattr(run, "call", boom)
    run._identity_audit({})
    said = [m["text"] for m in run.chat if m["who"] == "system"]
    assert "Everything else is built and passes. What is left could not be checked on this computer, so no fix round is started." in said, said[-3:]
    assert run.outcome.startswith("Done with open items: ") and ITEM_LINE in run.outcome and "BLOCKED_BY_EVIDENCE" not in run.outcome, run.outcome
    assert run.turn is None and not run.paused and len(run.audits) == 1 and receipts(run) == []
    assert summary(run)["status"] == "done_with_open_items"


def test_no_real_run_starts_and_a_passing_receipt_does_not_pass_the_item(folder_run, j2ft, monkeypatch):
    """AC-17 (FR-6)."""
    stop_rerun(monkeypatch, j2ft)
    run = checked_run(folder_run)      # W-2's planned real run checks the test's item and has not run
    audit(run, monkeypatch)
    monkeypatch.setattr(run, "call", boom)
    run._identity_audit({})
    assert receipts(run) == [] and run.outcome.startswith("Done with open items: W-2's real run has not run."), run.outcome
    assert ITEM_LINE in run.outcome
    other = checked_run(folder_run)
    add_row(other, "W-2", [2])      # its latest real run passed
    a = audit(other, monkeypatch)
    assert row(a)["pass"] is False and row(a)["note"].startswith("Code could not run this item's check") and "F-2" in a["mechanical"]["not_run"]


def test_a_stage_with_unchecked_items_says_so_and_takes_them_along(folder_run, j2ft, monkeypatch):
    """AC-26: a run of several stages never calls such a stage workable, and its last outcome can name the item."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    audit(run, monkeypatch)
    run.stages, run.stage_i = [FT, "website"], 0      # the folder's stage is the current one
    monkeypatch.setattr(run, "_advance", lambda i: True)
    monkeypatch.setattr(run, "call", boom)
    run._identity_audit({})
    said = [m["text"] for m in run.chat if m["who"] == "system"]
    assert any("has open items: " in t and ITEM_LINE in t for t in said) and not any("is workable: every check passes" in t for t in said), said[-3:]
    assert ITEM_LINE in run.stage_archive[-1]["blocked"]


def test_a_restart_keeps_the_labels_and_the_signature(folder_run, j2ft, monkeypatch, tmp_path):
    """AC-19: the cause is in the saved audit, so a run restored from its files reads the same."""
    run = mixed(folder_run, j2ft, monkeypatch)
    text, sig = limit(run)[0], j2ft.failure_signature(run.audits[-1])
    run.outcome = "Done with open items: x."
    run.save("goal.json", run.goal)
    run.save("workflows.json", run.workflows)
    summary(run)
    package = sys.modules[j2ft.__name__.rpartition(".")[0]]      # rehydrate imports J2 from its package: this module's copy
    monkeypatch.setattr(package, "j2", j2ft)
    monkeypatch.setattr(package, "j2_types", j2ft.j2_types)
    nxt = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261202-120001-0c75")
    nxt.rehydrate(run.dir)
    assert limit(nxt)[0] == text and f"({MACHINE})" in text
    assert j2ft.failure_signature(nxt.audits[-1]) == sig == [f"{FILE}|BLOCKED_BY_EVIDENCE"]


# ---------------------------------------------------------------------------------------------- the ending's side effects (FR-30, FR-31)
def test_no_playbook_from_a_run_with_unchecked_items(folder_run, j2ft, monkeypatch):
    """AC-28: nobody verified the work, so no playbook is made of it."""
    run = folder_run()
    stop_rerun(monkeypatch, j2ft)
    audit(run, monkeypatch)
    run.memory, saved = True, []
    monkeypatch.setattr(j2ft, "save_playbook", lambda pb, path=None: saved.append(pb))
    monkeypatch.setattr(run, "call", boom)      # the playbook is written with a model call: none is made
    run._identity_audit({})
    assert run.outcome.startswith("Done with open items: ") and saved == [] and run.playbook_saved is None


def test_the_milestone_email_says_done_with_open_items(site_run, j2, monkeypatch):
    """AC-29: the email may go out (to the mock recorder here), and it says what the outcome says."""
    run = site_run
    for k, v in (("J2_MILESTONE_EMAILS", "1"), ("J2_SEND_MODE", "mock"), ("J2_TEST_EMAIL", "me@example.com")):
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(j2.j2_send, "SENT", [])
    run.goal, run.budget, run.cycle, run.sites = {"statement": "A page.", "site_name": "Morning Files", "done_when": [T]}, 100, 1, [PAGE]
    os.makedirs(Path(run.dir) / "site", exist_ok=True)
    (Path(run.dir) / "site" / "index.html").write_text(PAGE)
    run.audits = [{"output": run.output, "cycle": 1, "version": 1, "rubric": [], "conditions": [], "extra_issues": [], "all_pass": False,
                   "results": [{**passing_rows([T])[0], "verdict": "BLOCKED_BY_EVIDENCE", "pass": False}],
                   "mechanical": {**j2.j2_check.check(PAGE), "not_run": {"F-1": {"cause": "no_browser"}}}}]
    monkeypatch.setattr(run, "call", boom)
    run._identity_audit({})
    assert run.outcome.startswith("Done with open items: "), run.outcome
    sent = j2.j2_send.SENT
    assert len(sent) == 1 and json.dumps(sent[0]).count("with open items") >= 1, sent
    mail = json.dumps(sent[0])
    assert "done with open items" in mail and "Done with open items: 1 could not be checked on this computer." in mail, mail
    rows = [x for x in map(json.loads, (Path(run.dir) / "receipts.jsonl").read_text().splitlines()) if x.get("type") == "deed-send-record"]
    assert [(x["mode"], x["sent"]) for x in rows] == [("mock", True)], rows      # one send, and only the mock recorder got it


# ---------------------------------------------------------------------------------------------- guards: a check that ran is as before
@pytest.mark.parametrize("case", ["exit-1", "time-limit", "import-crash"])
def test_a_check_that_ran_and_failed_is_unchanged(folder_run, j2ft, monkeypatch, case):
    """AC-9, AC-10, AC-11 (guards: green before and after)."""
    run = folder_run(test={"exit-1": FAILS, "import-crash": "import a_module_that_does_not_exist_b3\n"}.get(case, "x = 1\n"))
    if case == "time-limit":
        monkeypatch.setattr(j2ft, "sandbox_rerun", lambda *a, **k: {
            "pass": False, "exit": None, "evidence": "python3 test_sort_files.py ran past 1s without a sandbox and was stopped"})
    a = audit(run, monkeypatch)
    r = row(a)
    assert (r["verdict"], r["pass"]) == ("BLOCKED_BY_EVIDENCE", False) and r["note"].startswith("Code ran this item's check (test-passed): "), r
    assert "not_run" not in a["mechanical"] and ("exited 1" in r["note"]) is (case != "time-limit")
    assert j2ft.failure_signature(a) == [f"{TEST}|BLOCKED_BY_EVIDENCE"]
    assert f"done-when item 2 ({r['id']} BLOCKED_BY_EVIDENCE): {TEST}" in j2ft.workable(a)
    assert [f["id"] for f in adaptation(run, monkeypatch)[0]] == [r["id"]]
    text, _, drop = limit(run)
    assert text.splitlines()[1].endswith("(built but failing)") and drop == [TEST] and "could not" not in text


def test_a_malformed_target_is_still_a_pass_with_a_warning(doc_run):
    """AC-16 (a guard): D470's branch comes first and leaves no entry."""
    run, mech = doc_run.run, {}
    run.goal = {"statement": "x", "done_when": [T], "charter_items": [T], "item_checks": {T: chk("ids-unique", "All numbers")}}
    rows = passing_rows([T])
    run._item_check_gate(rows, REQS, mech)
    assert rows[0]["verdict"] == "PASS_WITH_WARNING" and rows[0]["pass"] is True and mech == {}
    warned = [m for m in run.chat if m.get("warning")]
    assert len(warned) == 1 and "could not run this check because of how it is written" in warned[0]["text"]
