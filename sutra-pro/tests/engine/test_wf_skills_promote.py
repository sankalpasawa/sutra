"""D679 (P195): the promotion test of a provisional skill (wf_skills_promote.py). The two model calls are functions here: no
model, no network. The planted cases: a skill whose arm does better is promoted, one whose arm does worse is dropped, and the
judge is never told which result had the skill."""
import json
import os
import random
from pathlib import Path

import pytest

from sutra_app.engine import wf_skills as S
from sutra_app.engine import wf_skills_promote as P

BODY = ("## Steps\n\n1. Read the service's own page on paging before you write the loop.\n2. Ask for the next page with the token "
        "the last reply gave, until a reply gives none.\n\n## Check the result\n\n- Count the items you hold against the total the "
        "service reports.\n\n## Gotchas\n\n- A page may come back empty while a token is still given: go on.\n")
DESC = "How to read every page of a paged web service. Use when a builder lists more items than one reply holds."
CHECK = {"type": "file-exists", "target": "notes/list.md", "expect": True, "text": "the list exists"}
WORKFLOW = {"id": "W-1", "name": "List every message", "purpose": "a full list", "outputs": ["notes/list.md"], "atoms": []}


@pytest.fixture
def lib(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))
    return tmp_path / "library"


@pytest.fixture
def used(lib, tmp_path):
    """A provisional skill, used once in a workflow whose replay is kept (its folder held one file before the build)."""
    S.save("paged-services", DESC, BODY)
    before = tmp_path / "out"
    before.mkdir()
    (before / "README.md").write_text("as the workflows before left it\n", encoding="utf-8")
    rid = S.save_replay("run-1-W-1", {"task": "YOUR WORKFLOW: list every message.", "tools": {"tools": ["Write"], "allow": ["Write"], "usd": 2.0},
                                      "checks": [CHECK, {"type": "test-passed", "target": "tests"}], "workflow": WORKFLOW}, str(before))
    S.record_use("paged-services", 1, True, run="run-1", workflow="W-1", replay=rid)
    return rid


def builder(good_when, seen=None):
    """A build that writes the list only in the arm `good_when` names ("skill", "baseline", "both" or "neither"), and a line that
    says which arm it was, for the scripted judge below."""
    def build(task, folder, tools, root):
        arm = "skill" if "SKILLS FOR YOUR WORKFLOW" in task else "baseline"
        if seen is not None:
            seen.append((arm, sorted(os.listdir(folder)), tools))
        if good_when in (arm, "both"):
            os.makedirs(os.path.join(folder, "notes"), exist_ok=True)
            Path(folder, "notes", "list.md").write_text(f"every message, built by the {arm} arm\n", encoding="utf-8")
        Path(folder, "say.txt").write_text(f"arm:{arm}\n", encoding="utf-8")
    return build


def judge_for(side, tasks=None):
    """A judge that prefers the result of `side` ("skill", "baseline" or None for "same"); it finds it by the builder's line."""
    def judge(task):
        if tasks is not None:
            tasks.append(task)
        a, b = task.split("RESULT A:\n", 1)[1].split("RESULT B:\n", 1)
        if side is None:
            return {"better": "same", "why": "no difference"}
        return {"better": "A" if f"arm:{side}" in a else "B", "why": "it lists more"}
    return judge


def run(build, judge, **kw):
    return P.promote("paged-services", build=build, judge=judge, rng=random.Random(7), now=1000, log=lambda s: None, **kw)


def test_a_skill_whose_arm_passes_more_checks_is_promoted_whatever_the_judge_says(used):
    res = run(builder("skill"), judge_for("baseline"))
    assert (res["ok"], res["winner"], res["status"]) == (True, "skill", "proven")
    trial, = res["test"]["trials"]
    assert trial["checks"] == {"skill": {"passed": 1, "failed": 0, "not_run": 1, "ran": [0]}, "baseline": {"passed": 0, "failed": 1, "not_run": 1, "ran": [0]}}
    rec = S.read("paged-services")
    assert rec["status"] == "proven" and rec["test"]["winner"] == "skill" and rec["test"]["version"] == 1 and rec["test"]["replay"] == used


def test_a_skill_whose_arm_passes_fewer_checks_is_dropped_whatever_the_judge_says(used):
    res = run(builder("baseline"), judge_for("skill"))
    assert (res["winner"], res["status"]) == ("baseline", "dropped")
    rec = S.read("paged-services")
    assert "without it was better" in rec["why"] and rec["test"]["winner"] == "baseline" and S.handout("paged-services") is None


def test_on_equal_checks_the_judge_decides(used):
    assert run(builder("both"), judge_for("skill"))["status"] == "proven"


def test_on_equal_checks_a_judge_for_the_baseline_drops_the_skill(used):
    assert run(builder("both"), judge_for("baseline"))["status"] == "dropped"


def test_a_tie_drops_the_skill_unless_the_setting_keeps_it(used, lib):
    res = run(builder("both"), judge_for(None))
    assert (res["winner"], res["status"]) == ("tie", "dropped") and "no better than no skill" in S.read("paged-services")["why"]


def test_a_tie_keeps_the_skill_on_trial_when_the_setting_says_keep(used, lib):
    (Path(S.root()) / "settings.json").write_text(json.dumps({"promotion": {"tie": "keep"}}), encoding="utf-8")
    res = run(builder("both"), judge_for(None))
    assert (res["winner"], res["status"]) == ("tie", "provisional") and S.read("paged-services")["test"] is None


def test_the_judge_is_never_told_which_result_had_the_skill(used):
    tasks, sides = [], set()
    for seed in range(12):
        S.read("paged-services")      # the skill is promoted by the first run; each later run is refused, so make it fresh
        res = P.promote("paged-services", build=builder("both"), judge=judge_for(None, tasks), rng=random.Random(seed), now=2000 + seed,
                        log=lambda s: None, cfg={**S.settings(), "promotion": {**S.settings()["promotion"], "tie": "keep"}})
        sides.add(res["test"]["trials"][0]["a"])
    assert sides == {"skill", "baseline"}, "which side is A is drawn, so A is sometimes the skill and sometimes not"
    for task in tasks:
        head = task.split("RESULT A:", 1)[0]
        assert "paged-services" not in task.replace("arm:", "") and BODY.strip() not in task and "SKILLS FOR YOUR WORKFLOW" not in task
        assert "skill" not in head.lower() and "baseline" not in head.lower()


def test_each_arm_starts_from_the_folder_as_it_stood_and_only_the_skill_arm_gets_the_text(used):
    seen = []
    run(builder("both", seen), judge_for("skill"))
    assert sorted(a for a, _, _ in seen) == ["baseline", "skill"]
    assert all(files == ["README.md"] and tools["tools"] == ["Write"] for _, files, tools in seen)


def test_more_trials_go_by_the_majority(used, lib):
    (Path(S.root()) / "settings.json").write_text(json.dumps({"promotion": {"trials": 3}}), encoding="utf-8")
    calls = []

    def judge(task):      # the skill's result wins twice, loses once
        calls.append(1)
        a, b = task.split("RESULT A:\n", 1)[1].split("RESULT B:\n", 1)
        side = "baseline" if len(calls) == 2 else "skill"
        return {"better": "A" if f"arm:{side}" in a else "B"}
    res = run(builder("both"), judge)
    assert [t["winner"] for t in res["test"]["trials"]] == ["skill", "baseline", "skill"] and res["status"] == "proven"


@pytest.mark.parametrize("prepare, why", [
    (lambda: None, "no such skill"),
    (lambda: (S.save("paged-services", DESC, BODY), S.promote("paged-services", {"winner": "skill", "version": 1})), "is proven"),
    (lambda: (S.save("paged-services", DESC, BODY), S.drop("paged-services", "x")), "no such skill"),
    (lambda: S.save("paged-services", DESC, BODY), "no workflow it was used in"),
    (lambda: (S.save("paged-services", DESC, BODY), S.record_use("paged-services", 1, True, replay="gone")), "no workflow it was used in"),
])
def test_no_test_runs_without_a_provisional_skill_and_a_kept_workflow(lib, prepare, why):
    prepare()
    before = (S.read("paged-services") or {}).get("status")
    res = P.promote("paged-services", build=lambda *a: 1 / 0, judge=lambda *a: 1 / 0, log=lambda s: None)
    assert res["ok"] is False and why in res["why"] and (S.read("paged-services") or {}).get("status") == before


def test_a_replay_of_an_older_trial_is_not_used(used):
    S.drop("paged-services", "an owner dropped it")
    S.save("paged-services", DESC, BODY + "- A better trap.\n")      # dropped, then written again: on trial from version 2
    assert S.read("paged-services")["since"] == 2
    assert P.promote("paged-services", build=lambda *a: 1 / 0, judge=lambda *a: 1 / 0, log=lambda s: None)["ok"] is False


def test_the_rule_of_one_trial_and_of_the_whole_test():
    c = lambda failed: {"passed": 0, "failed": failed, "not_run": 0}      # noqa: E731
    assert P.decide(c(0), c(1), "baseline") == "skill" and P.decide(c(2), c(1), "skill") == "baseline"
    assert P.decide(c(1), c(1), "skill") == "skill" and P.decide(c(1), c(1), "baseline") == "baseline"
    assert P.decide(c(0), c(0), "same") == "tie"
    assert P.decide(c(0), c(0), None) == "incomplete" and P.decide(c(0), c(0), "A") == "incomplete", "no usable answer is no result"
    skipped = {"passed": 1, "failed": 0, "not_run": 2}
    assert P.decide(skipped, {"passed": 2, "failed": 1, "not_run": 0}, "baseline") == "baseline", "checks decide only when both ran the same ones"
    assert P.overall(["skill", "tie", "baseline"]) == "tie" and P.overall(["skill", "tie"]) == "skill"
    assert P.overall(["baseline", "baseline", "skill"]) == "baseline" and P.overall([]) == "incomplete"
    assert P.overall(["skill", "incomplete"]) == "incomplete"


def test_only_the_checks_code_can_run_on_a_bare_folder_count(tmp_path):
    (tmp_path / "notes").mkdir()
    (tmp_path / "notes" / "list.md").write_text("x", encoding="utf-8")
    checks = [CHECK, {**CHECK, "target": "notes/missing.md"}, {"type": "test-passed", "target": "tests"}, "junk"]
    assert P.run_checks(checks, str(tmp_path), ["file-exists"]) == {"passed": 1, "failed": 1, "not_run": 1, "ran": [0, 1]}
    assert P.run_checks(checks, str(tmp_path), []) == {"passed": 0, "failed": 0, "not_run": 3, "ran": []}


def test_what_the_judge_reads_is_cut_to_the_limit(tmp_path):
    (tmp_path / "a.md").write_text("a" * 500, encoding="utf-8")
    (tmp_path / "b.bin").write_bytes(b"\xff\xfe\x00")
    got = P.gather(str(tmp_path), 120)
    assert got.startswith("--- a.md ---\n") and got.endswith("(the rest is cut)") and len(got) < 160
    assert "(not text, 3 bytes)" in P.gather(str(tmp_path), 5000) and P.gather(str(tmp_path / "none"), 100) == "(no file was written)"


def test_the_command_lists_the_skills_without_spending(used, lib, capsys):
    S.record_use("paged-services", 1, True)
    assert P.main(["--list", "--data-dir", str(lib.parent)]) == 0
    assert "paged-services  v1  on trial  used in 2 builds, 2 passed  ready to test" in capsys.readouterr().out


def test_the_command_shows_one_skill_and_drops_it_by_hand_without_spending(used, lib, capsys):
    S.record_use("paged-services", 1, False, run="run-2", workflow="W-4", notes=["Say that the token can expire."])
    assert P.main(["paged-services", "--show", "--data-dir", str(lib.parent)]) == 0
    out = capsys.readouterr().out
    assert "paged-services  v1  on trial" in out and "when to use: " + DESC in out and "used in 2, 1 passed their checks" in out
    assert "v1  failed  run-2 W-4" in out and "note: Say that the token can expire." in out
    assert P.main(["paged-services", "--drop", "the owner no longer wants it", "--data-dir", str(lib.parent)]) == 0
    assert "is dropped" in capsys.readouterr().out and S.read("paged-services")["why"] == "the owner no longer wants it"
    assert P.main(["paged-services", "--show", "--data-dir", str(lib.parent)]) == 0
    assert "dropped  (the owner no longer wants it)" in capsys.readouterr().out
    assert P.main(["nothing-here", "--show", "--data-dir", str(lib.parent)]) == 1


def test_the_command_says_what_the_last_test_showed(used, lib, capsys):
    run(builder("skill"), judge_for("baseline"))
    assert P.main(["paged-services", "--show", "--data-dir", str(lib.parent)]) == 0
    out = capsys.readouterr().out
    assert "paged-services  v1  proven" in out and "of version 1: the build with the skill did better" in out
    assert "trial 1: checks failed with the skill 0, without it 1; the judge picked the build without the skill (it lists more)" in out


def test_the_command_reads_the_home_folder_written_as_a_tilde(used, lib, capsys, monkeypatch):
    monkeypatch.setenv("HOME", str(lib.parent))
    monkeypatch.setenv("USERPROFILE", str(lib.parent))
    assert P.main(["--list", "--data-dir", "~"]) == 0 and "paged-services" in capsys.readouterr().out


def test_the_list_of_an_empty_library_says_how_a_skill_gets_there(lib, capsys):
    assert P.main(["--list", "--data-dir", str(lib.parent)]) == 0
    assert "holds no skill yet" in capsys.readouterr().out


def test_only_the_newest_tests_folders_are_kept(used, lib):
    (Path(S.root()) / "settings.json").write_text(json.dumps({"promotion": {"tie": "keep", "keep_tests": 2}}), encoding="utf-8")
    for n in range(4):
        P.promote("paged-services", build=builder("both"), judge=judge_for(None), rng=random.Random(n), now=5000 + n, log=lambda s: None)
    kept = sorted(p.name.rsplit("-", 1)[0] for p in (Path(S.root()) / "_tests").iterdir())
    assert kept == ["paged-services-v1-5002", "paged-services-v1-5003"]



@pytest.mark.parametrize("answer", [{}, {"better": "maybe"}, None, "boom"])
def test_a_judge_that_gives_no_usable_answer_changes_nothing(used, answer):
    """F7 of review round 1: equal checks and an empty, unknown or failed answer: the test is incomplete and the skill stays on trial."""
    def judge(task):
        if answer == "boom":
            raise RuntimeError("the call failed")
        return answer
    res = run(builder("both"), judge)
    assert (res["winner"], res["status"], res["applied"]) == ("incomplete", "provisional", False) and S.read("paged-services")["test"] is None


def test_a_result_is_never_applied_to_a_version_that_was_not_tested(used):
    """F6 of review round 1: a new version arrives while v1 is tested; v1 loses; v2 stays on trial."""
    def build(task, folder, tools, root):
        if not S.read("paged-services")["version"] == 2:
            S.save("paged-services", DESC, BODY + "- A newer trap.\n")
        return builder("baseline")(task, folder, tools, root)
    res = run(build, judge_for("baseline"))
    assert res["winner"] == "baseline" and res["applied"] is False and "changed while it was tested" in res["stale"]
    rec = S.read("paged-services")
    assert (rec["version"], rec["status"]) == (2, "provisional")


def test_the_judge_reads_only_what_each_build_wrote_and_never_a_secret(used, lib):
    """F10 of review round 1: a file the build did not change is not sent; a file with a secret is held back."""
    replay = S.read_replay(used)
    Path(replay["before"], "private-notes.md").write_text("PRIVATE-MARKER that no build touched\n", encoding="utf-8")
    tasks = []

    def build(task, folder, tools, root):
        builder("both")(task, folder, tools, root)
        Path(folder, "leak.md").write_text("- write to someone@realcompany.io\n", encoding="utf-8")
    run(build, judge_for(None, tasks))
    assert tasks and all("PRIVATE-MARKER" not in t and "README.md" not in t for t in tasks)
    assert all("someone@realcompany.io" not in t and "leak.md ---\n(held back" in t for t in tasks)
    assert all("notes/list.md" in t for t in tasks)


def test_no_test_runs_on_a_replay_that_is_not_whole(lib, tmp_path):
    """F4 of review round 1: a replay whose folder was over the size limit is never built again."""
    S.save("paged-services", DESC, BODY)
    (Path(S.root()) / "settings.json").write_text(json.dumps({"promotion": {"snapshot_max_files": 0}}), encoding="utf-8")
    folder = tmp_path / "big"
    folder.mkdir()
    (folder / "a.md").write_text("x", encoding="utf-8")
    rid = S.save_replay("big", {"task": "t", "tools": {"tools": ["Write"]}}, str(folder))
    S.record_use("paged-services", 1, True, replay=rid)
    res = P.promote("paged-services", build=lambda *a: 1 / 0, judge=lambda *a: 1 / 0, log=lambda s: None)
    assert res["ok"] is False and "kept whole" in res["why"]



def test_the_other_skills_of_the_build_are_in_both_arms(used, lib):
    """Round 2 F2: the build had a second skill; both arms get it, only one gets the tested skill."""
    rep = Path(S.read_replay(used)["before"]).parent / "replay.json"
    data = json.loads(rep.read_text(encoding="utf-8"))
    data["skills"] = [{"name": "co-skill", "version": 1, "status": "proven", "description": "d", "body": "CO-SKILL-BODY", "sha": "x"},
                      {"name": "paged-services", "version": 1, "status": "provisional", "description": DESC, "body": BODY, "sha": "y"}]
    rep.write_text(json.dumps(data), encoding="utf-8")
    seen = []

    def build(task, folder, tools, root):
        seen.append(("CO-SKILL-BODY" in task, "--- SKILL paged-services" in task))
        builder("both")(task, folder, tools, root)
    run(build, judge_for(None))
    assert sorted(seen) == [(True, False), (True, True)]


def test_different_checks_never_overrule_the_judge(tmp_path):
    """Round 2 F10: each arm ran a different check: the judge decides."""
    a = {"passed": 1, "failed": 0, "not_run": 1, "ran": [0]}
    b = {"passed": 0, "failed": 1, "not_run": 1, "ran": [1]}
    assert P.decide(a, b, "baseline") == "baseline"
    assert P.decide(a, {**b, "ran": [0]}, "baseline") == "skill"


def test_the_judge_never_reads_a_field_or_a_file_name_the_cleaning_check_refuses(used, lib):
    """Round 2 F4."""
    rep = Path(S.read_replay(used)["before"]).parent / "replay.json"
    data = json.loads(rep.read_text(encoding="utf-8"))
    data["workflow"] = {**data["workflow"], "purpose": "mail someone@realcompany.io the list"}
    rep.write_text(json.dumps(data), encoding="utf-8")
    tasks = []

    def build(task, folder, tools, root):
        builder("both")(task, folder, tools, root)
        Path(folder, "someone@realcompany.io.md").write_text("x\n", encoding="utf-8")
    run(build, judge_for(None, tasks))
    assert tasks and all("someone@realcompany.io" not in t for t in tasks) and all("held back" in t for t in tasks)



def test_a_command_for_one_version_spends_nothing_once_the_skill_moved_on(used):
    """Round 4 F3: the Library's command names the version it tests."""
    S.record_use("paged-services", 1, True, run="run-2", workflow="W-1")      # a second use, so the skill is ready for its test
    S.save("paged-services", DESC, BODY + "- A newer trap.\n", into="paged-services")
    res = P.promote("paged-services", build=lambda *a: 1 / 0, judge=lambda *a: 1 / 0, log=lambda s: None, expect=1)
    assert res["ok"] is False and "version 2 now, not version 1" in res["why"]
    rec = S.read("paged-services")
    assert S.view("paged-services")["replay_version"] == 1 and rec["version"] == 2, "the build kept for the test used version 1"


def test_a_command_for_one_kept_build_spends_nothing_once_another_is_kept(used, tmp_path):
    """Round 5 F3: the command names the kept build too; a newer passing use keeps another, and the old command stops."""
    S.record_use("paged-services", 1, True, run="run-2", workflow="W-1")
    first = S.view("paged-services")["replay_id"]
    assert first == used and S.view("paged-services")["replay_workflow"]
    later = tmp_path / "later"
    later.mkdir()
    rid = S.save_replay("run-3-W-4", {"task": "YOUR WORKFLOW: another.", "tools": {"tools": ["Write"]}, "checks": [CHECK],
                                      "workflow": {**WORKFLOW, "name": "Another workflow"}}, str(later))
    S.record_use("paged-services", 1, True, run="run-3", workflow="W-4", replay=rid, now=4102444800)      # a later use
    assert S.view("paged-services")["replay_id"] == rid != first
    res = P.promote("paged-services", build=lambda *a: 1 / 0, judge=lambda *a: 1 / 0, log=lambda s: None, expect=1, expect_replay=first)
    assert res["ok"] is False and "no longer the one kept" in res["why"] and S.read("paged-services")["status"] == S.PROVISIONAL


def test_a_build_that_fails_ends_the_test_incomplete_and_changes_nothing(used):
    """Round 5 F4: arm A built, arm B's call was refused: no result, the skill stays on trial, and the owner is told why."""
    S.record_use("paged-services", 1, True, run="run-2", workflow="W-1")
    calls = []

    def build(task, folder, tools, root):
        calls.append(task)
        if len(calls) == 2:
            raise RuntimeError("the connector refused the request")
        builder("both")(task, folder, tools, root)
    res = run(build, lambda t: 1 / 0)
    assert res["ok"] is False and res["incomplete"] is True and "result B of trial 1 failed (RuntimeError" in res["why"]
    rec = S.read("paged-services")
    assert rec["status"] == S.PROVISIONAL and rec.get("test") is None and len(calls) == 2


def test_the_command_line_says_an_incomplete_test_and_what_it_spent(used, lib, monkeypatch, capsys):
    S.record_use("paged-services", 1, True, run="run-2", workflow="W-1")
    data = lib.parent
    monkeypatch.setattr(P, "promote", lambda *a, **k: {"ok": False, "incomplete": True, "why": "building result B of trial 1 failed (X: y)"})
    import sutra_app.connectors.engine_port as EP
    monkeypatch.setattr(EP, "make_port", lambda spec: None)
    from sutra_app.engine import llm
    monkeypatch.setattr(llm, "configure", lambda port: None)
    assert P.main(["paged-services", "--data-dir", str(data)]) == 1
    out = capsys.readouterr().out
    assert "The test did not finish: building result B" in out and "made 0 model calls that finished" in out
