"""D824 to D829: what cost the short test run of 22 December (j2-20261222-112154-8aee) its repair rounds. A check that names a guessed
folder, a "blocked" answer over passing checks, parts that never met in a test, fixes split across workflows, a sandbox that did not
start read as the program's failure, and the wrong sentence for work that only waited its turn. Offline only."""
import os
from pathlib import Path

import pytest

from sutra_app.engine import winsandbox
from test_builder_retry_sut77 import _build
from test_engine_patches import FT, inbox_run, digest_row, j2ft  # noqa: F401
from test_real_data_dry_run import READER, rows, world, write  # noqa: F401

NOTE = {"text": "the file exists", "type": "file-exists", "target": "notes/W-1.md", "expect": True}
TESTED = {"text": "its tests pass", "type": "test-passed", "target": "tests/test_w1.py", "expect": True}


def put(folder, path, text="x"):
    p = Path(folder) / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


# ---- D824: the file where the plan put it
def test_d824_a_check_that_names_a_guessed_folder_reads_the_one_file_of_that_name(j2ft, tmp_path):
    put(tmp_path, "web/index.html", "<main>Digest</main>")
    put(tmp_path, "node_modules/x/index.html")
    chk = {"type": "test-passed", "target": "pulse/web/index.html"}
    got, at = j2ft.found_check(chk, str(tmp_path))
    assert got["target"] == at == "web/index.html" and chk["target"] == "pulse/web/index.html", "the stored check is not changed"
    t, at = j2ft.found_check({"type": "test-passed", "target": ["pulse/web/index.html"]}, str(tmp_path))
    assert (t["target"], at) == ("web/index.html", "web/index.html")


@pytest.mark.parametrize("files", [(), ("a/index.html", "b/index.html"), ("pulse/web/index.html", "web/index.html")])
def test_d824_no_file_two_files_or_the_named_file_leave_the_check_alone(j2ft, tmp_path, files):
    for f in files:
        put(tmp_path, f)
    chk = {"type": "test-passed", "target": "pulse/web/index.html"}
    assert j2ft.found_check(chk, str(tmp_path)) == (chk, "")


def test_d824_a_file_check_type_is_followed_and_a_missing_file_is_marked(j2ft, tmp_path):
    t = next(k for k, v in j2ft.CHECK_READS.items() if v == "file")
    put(tmp_path, "web/index.html")
    assert j2ft.found_check({"type": t, "file": "pulse/web/index.html"}, str(tmp_path))[1] == "web/index.html"
    res = j2ft.file_check({"type": t, "file": "gone.html", "target": "x"}, str(tmp_path))
    assert res["pass"] is None and res["missing"] is True


@pytest.mark.parametrize("missing", [True, False])
def test_d824_audit_may_replace_a_check_whose_file_is_not_there(tmp_path, missing):
    from test_engine_patches import fresh_j2
    from test_rewrite_check_d740 import OLD, PEN, gate, setup
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run, asked = setup(j2, tmp_path, {"say": "it is in game.js", "check": {**OLD, "file": "game.js"}})
        new = run._run_item_check
        run._run_item_check = lambda c, k, b, m: new(c, k, b, m) if k.get("file") == "game.js" else \
            {"pass": None, "evidence": "not in the folder yet", **({"missing": True} if missing else {})}
        assert (gate(run)["pass"] is True) is missing and len(asked) == (1 if missing else 0)


# ---- D825: blocked, and every check passes
def _tested(j2ft, monkeypatch, result):
    checks = j2ft.J2Run._run_checks

    def run(self, w, *a, **kw):
        w["atoms"][0]["verification"] = [NOTE, TESTED]
        return checks(self, w, *a, **kw)
    monkeypatch.setattr(j2ft.J2Run, "_run_checks", run)
    monkeypatch.setattr(j2ft, "sandbox_rerun", lambda *a, **k: {"pass": result, "exit": 0 if result else 1, "evidence": "made up"})


BLOCKED = {"blocked": True, "blocked_reason": "I cannot do the real run", "write": True}


def test_d825_a_blocked_answer_over_passing_tests_is_built_at_once(j2ft, tmp_path, monkeypatch):
    _tested(j2ft, monkeypatch, True)
    run, w, prompts = _build(j2ft, tmp_path, monkeypatch, [BLOCKED])
    assert len(prompts) == 1 and w["status"] == "done"
    assert any("I cannot do the real run" in m["text"] for m in run.chat), "the reason is said"


def test_d825_also_on_its_last_attempt(j2ft, tmp_path, monkeypatch):
    _tested(j2ft, monkeypatch, True)
    first = {"blocked": True, "blocked_reason": "no shell"}      # its file is not there yet
    _, w, prompts = _build(j2ft, tmp_path, monkeypatch, [first, first, BLOCKED])
    assert len(prompts) == 3 and w["status"] == "done"


@pytest.mark.parametrize("result", [False, None])
def test_d825_a_test_that_fails_or_did_not_run_proves_nothing(j2ft, tmp_path, monkeypatch, result):
    _tested(j2ft, monkeypatch, result)
    _, w, prompts = _build(j2ft, tmp_path, monkeypatch, [BLOCKED])
    assert len(prompts) > 1 and w["status"] != "done"


def test_d825_a_file_that_is_only_there_proves_nothing(j2ft, tmp_path, monkeypatch):
    _, w, prompts = _build(j2ft, tmp_path, monkeypatch, [BLOCKED])
    assert len(prompts) > 1 and w["status"] != "done"


# ---- D826: the real parts together
def test_d826_a_builder_is_told_to_read_and_test_the_real_parts(j2ft, tmp_path, monkeypatch):
    _, _, prompts = _build(j2ft, tmp_path, monkeypatch, [{"blocked": False, "blocked_reason": None, "write": True}])
    assert j2ft.REAL_PARTS_RULE in prompts[0]
    role = (Path(j2ft.__file__).parent / "agents" / "j2" / "adaptation.md").read_text(encoding="utf-8")
    assert "runs the two real parts together" in role


# ---- D828: a sandbox that did not start
def test_d828_the_refusal_is_known():
    line = "Error: The session would grant a path that reaches one excluded by the profile"
    assert any(line.startswith(p) for p, _ in winsandbox.REFUSAL_PREFIXES)


def test_d828_a_dry_run_that_could_not_start_is_not_sent_back_to_the_builder(world, j2ft, monkeypatch):
    run, w, _, _ = world
    write(run, READER)
    done, back = [], []
    monkeypatch.setattr(run, "_goal_done", lambda r: done.append(r))
    monkeypatch.setattr(run, "_real_run_back", lambda *a: back.append(a) or True)
    said = {"ran": False, "exit": None, "could_not_start": True, "evidence": "not run: the sandbox could not start: made up"}
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: dict(said))
    assert run._dry_run_once(w, {"say": "x"}, "b1", False) is True
    assert not back and done == [{"say": "x"}]
    row = rows(run, "real_run")[-1]
    assert row["ran"] is False and row["evidence"] == said["evidence"]
    monkeypatch.setattr(j2ft, "real_run", lambda *a, **k: {"ran": False, "exit": None, "evidence": "not run: no such command"})
    run._dry_run_once(w, {"say": "x"}, "b1", False)
    assert len(back) == 1, "a program that is itself at fault still goes back"


# ---- D829: held for its turn
def test_d829_held_work_that_waits_for_a_part_says_so(inbox_run):
    run = inbox_run
    run._agree([digest_row(), digest_row(id="b", name="b", covers=[2], dependencies=["digest_send_record"])])
    for w in run.workflows:
        w["status"] = "held"
    assert run._parked_lines() == ["digest send record is not built: it was on hold and the team did not settle why",
                                   "b is not built: it waits for a part that is not built"]


# ---- D827: fixes that meet are one workflow
def test_d827_the_fix_round_is_told_to_keep_connected_fixes_together(j2ft):
    src = Path(j2ft.__file__).read_text(encoding="utf-8")
    told = src[src.index("THE BUILT FOLDER: you can read it"):][:1600]
    assert "Fixes that meet are one " in told and "Never move or rename a working file" in told
