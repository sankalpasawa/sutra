"""D679 (P195): what a run does with workflow skills (wf_skills_run.py), through j2.py's three call sites.

With J2_WORKFLOW_SKILLS on, a batch of registered workflows gets one Adaptation call that states each one's needs and names a
skill for each; a named source skill is taken into the library, a need no skill covers gets one written; the builder's task holds
the text of each skill as the library hands it out; after the build each use is recorded with pass or fail and the builder's notes.
With the switch off none of this happens: no call, no file, no byte of a prompt. Made-up run and replies: no network, no model.
"""
import json
import os
from pathlib import Path

import pytest

from sutra_app.engine import model_choice, wf_skills, wf_skills_run
from sutra_app.engine import rehydrate
from test_engine_patches import FT, j2ft, sort_proposals, sort_run  # noqa: F401
from test_pulse_blockers import PROFILE, wf

BODY = ("## Steps\n\n1. Read the service's own page on paging before you write the loop.\n2. Ask for the next page with the token "
        "the last reply gave, until a reply gives none.\n\n## Check the result\n\n- Count the items you hold against the total the "
        "service reports.\n\n## Gotchas\n\n- A page may come back empty while a token is still given: go on.\n")
DESC = "How to read every page of a paged web service. Use when a builder lists more items than one reply holds."


@pytest.fixture
def lib(tmp_path, monkeypatch):
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))
    return tmp_path / "library"


@pytest.fixture
def on(lib, monkeypatch):
    monkeypatch.setenv("J2_WORKFLOW_SKILLS", "1")
    return lib


def a_run(j2ft, tmp_path, monkeypatch, replies=None, adaptation=None):
    """A run on the general path with W-1 registered. Its builder answers `replies` in turn and writes its file; an Adaptation call
    answers from `adaptation` ({"assign", "draft", "rewrite"}: a reply, or a list of replies taken in turn). Returns (run, W-1,
    the builder's prompts, the Adaptation calls as (format, task))."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    run = j2ft.J2Run(run_dir=tmp_path / "runs" / "j2-20261214-120000-5c11")
    run._apply_output(FT)
    run.goal, run.budget = {"statement": "profile the mail", "done_when": [PROFILE], "charter_items": [PROFILE]}, 100
    os.makedirs(run._out_dir(), exist_ok=True)
    w = {**wf("W-1", "List every message of the mailbox", "running"), "how": model_choice.how("analyze", "judge", "r", [], True)}
    run.workflows = [w]
    j2ft.add_workflow_agent("W-1")
    prompts, asked, replies, adaptation = [], [], list(replies or [{}]), dict(adaptation or {})

    def call(fn, fmt, prompt, mock, **kw):
        if fn == "adaptation":
            asked.append((fmt, prompt))
            key = "assign" if fmt == wf_skills.ASSIGN_FMT else "draft" if fmt == wf_skills.DRAFT_FMT else "rewrite"
            r = adaptation.get(key)
            if isinstance(r, list):
                r = r.pop(0) if r else None
            return r if r is not None else json.loads(mock())
        prompts.append(prompt)
        if isinstance(replies[min(len(prompts), len(replies)) - 1], Exception):
            raise replies[min(len(prompts), len(replies)) - 1]      # a call that never answered is never logged, as in `call`
        run.calls += 1
        run.call_log.append({"id": run.calls, "fn": fn})      # an answered call is logged, as `call` logs it
        (Path(run._out_dir()) / "notes").mkdir(exist_ok=True)
        (Path(run._out_dir()) / "notes" / "W-1.md").write_text("# Messages\n")
        return {"say": "@Coordination done", "human_output": "I wrote it.", "atom_human_output": "The list.", "blocked": False,
                "blocked_reason": None, **replies[min(len(prompts), len(replies)) - 1]}
    run.call = call
    return run, w, prompts, asked


def build(run, w):
    run._run_tools(w, {"id": "W-1", "name": w["name"], "outputs": w["outputs"]}, 3)


def pick(name, need="how the service pages its lists"):
    return {"say": "W-1 gets a skill.", "workflows": [{"id": "W-1", "needs": [{"need": need, "skill": name}]}]}


def test_off_nothing_is_asked_written_or_added(j2ft, tmp_path, monkeypatch, lib):      # J2_WORKFLOW_SKILLS unset
    wf_skills.save("paged-services", DESC, BODY, lib=str(lib))
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    how = dict(w["how"])
    wf_skills_run.assign(run, [w])
    build(run, w)
    assert asked == [] and w["how"] == how and w["status"] == "done"
    assert "SKILLS FOR YOUR WORKFLOW" not in prompts[0] and "paged" not in prompts[0]
    assert not (Path(run.dir) / "workflow_skills").exists() and wf_skills.uses("paged-services", str(lib)) == []


def test_a_library_skill_goes_into_the_brief_and_its_use_is_recorded(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    note = {"skill_notes": [{"skill": "paged-services", "note": "Say that the token can expire after an hour."}]}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, replies=[note], adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    assert len(asked) == 1 and "paged-services" in asked[0][1], "one call, and the index names the skill"
    assert w["how"]["skills"] == ["paged-services v1 (provisional)"]
    build(run, w)
    assert w["status"] == "done"
    block = prompts[0].split("SKILLS FOR YOUR WORKFLOW", 1)[1]
    assert BODY.strip() in block and "--- SKILL paged-services v1 (provisional): " + DESC in block, "the builder reads the stored text"
    assert '"skill_notes"' in block
    use, = wf_skills.uses("paged-services")
    assert (use["version"], use["passed"], use["workflow"], use["notes"]) == (1, True, "W-1", [note["skill_notes"][0]["note"]])
    rec = json.loads((Path(run.dir) / "workflow_skills" / "W-1.json").read_text(encoding="utf-8"))
    assert rec["skills"][0]["given"] is True and rec["uses"][0]["passed"] is True
    replay = wf_skills.read_replay(rec["replay"])
    assert use["replay"] == rec["replay"] == "j2-20261214-120000-5c11-w-1-1"
    assert replay["task"] in prompts[0] and "SKILLS FOR YOUR WORKFLOW" not in replay["task"], "the task as it was before its skills"
    assert replay["checks"] == w["atoms"][0]["verification"] and replay["tools"]["tools"] and replay["snapshot"] is True


def test_a_workflow_that_needs_nothing_gets_nothing(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch,
                                   adaptation={"assign": {"say": "None needs one.", "workflows": [{"id": "W-1", "needs": []}]}})
    wf_skills_run.assign(run, [w])
    build(run, w)
    assert len(asked) == 1 and w["how"]["skills"] == [] and "SKILLS FOR YOUR WORKFLOW" not in prompts[0]
    assert not (Path(run.dir) / "workflow_skills").exists() and wf_skills.uses("paged-services") == []


def test_a_need_no_skill_covers_gets_a_skill_written(j2ft, tmp_path, monkeypatch, on):
    draft = {"name": "Paged Services", "description": DESC, "body": BODY}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick(None), "draft": draft})
    wf_skills_run.assign(run, [w])
    assert [f for f, _ in asked] == [wf_skills.ASSIGN_FMT, wf_skills.DRAFT_FMT]
    rec = wf_skills.read("paged-services")
    assert rec["status"] == "provisional" and rec["versions"][0]["source"]["kind"] == "written"
    assert rec["versions"][0]["made_by"] == {"run": "j2-20261214-120000-5c11", "workflow": "W-1"}
    assert w["how"]["skills"] == ["paged-services v1 (provisional)"]
    build(run, w)
    assert BODY.strip() in prompts[0]


def test_a_written_skill_that_fails_the_lint_is_sent_back_once_then_left_out(j2ft, tmp_path, monkeypatch, on):
    bad = {"name": "paged-services", "description": "Paging.", "body": "too short"}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick(None), "draft": [bad, bad]})
    wf_skills_run.assign(run, [w])
    assert len(asked) == 3 and "YOUR SKILL WAS REFUSED" in asked[2][1] and "S2:" in asked[2][1]
    assert wf_skills.names() == [] and w["how"]["skills"] == []
    build(run, w)
    assert "SKILLS FOR YOUR WORKFLOW" not in prompts[0]
    assert json.loads((Path(run.dir) / "workflow_skills" / "W-1.json").read_text(encoding="utf-8"))["unmet"]


def test_a_source_skill_is_taken_as_text_only(j2ft, tmp_path, monkeypatch, on):
    src = tmp_path / "source" / "paged-services"
    (src / "scripts").mkdir(parents=True)
    (src / "SKILL.md").write_text(wf_skills.render("paged-services", DESC, BODY), encoding="utf-8")
    (src / "scripts" / "run.py").write_text("print('never run')\n", encoding="utf-8")
    os.makedirs(wf_skills.root())
    (Path(wf_skills.root()) / "settings.json").write_text(json.dumps(
        {"sources": [{"name": "local", "kind": "folder", "path": str(tmp_path / "source")}]}), encoding="utf-8")
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": [pick("paged-services"), pick("paged-services")]})
    wf_skills_run.assign(run, [w])
    assert '"source": "local"' not in asked[0][1] and '"source": "local"' in asked[1][1], "the sources come second, for the open needs only"
    assert "OPEN NEEDS" in asked[1][1]
    rec = wf_skills.read("paged-services")
    assert rec["status"] == "provisional" and rec["versions"][0]["source"] == {"kind": "internet", "source": "local",
                                                                               "ref": "paged-services/SKILL.md", "commit": None}
    files = sorted(str(p.relative_to(wf_skills.root())).replace(os.sep, "/") for p in Path(wf_skills.root()).rglob("*") if p.is_file())
    assert files == ["paged-services/skill.json", "paged-services/v1/SKILL.md", "settings.json"], "the script never lands"
    build(run, w)
    assert BODY.strip() in prompts[0]


def test_a_failed_build_is_recorded_as_a_failed_use(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    w["atoms"][0]["verification"][0]["target"] = "notes/never-written.md"
    wf_skills_run.assign(run, [w])
    build(run, w)
    use, = wf_skills.uses("paged-services")
    assert use["passed"] is False and use["attempts"] >= 1


def test_a_dropped_skill_is_not_handed_out_even_when_it_was_assigned(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    wf_skills.drop("paged-services", "an owner dropped it")
    build(run, w)
    assert "SKILLS FOR YOUR WORKFLOW" not in prompts[0] and wf_skills.uses("paged-services") == []


def test_notes_correct_a_provisional_skill_before_its_next_use(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    wf_skills.record_use("paged-services", 1, True, notes=["Say that the token can expire after an hour."])
    better = {"description": DESC, "body": BODY + "- A token can expire after an hour: start again from the first page.\n",
              "changed": "added the expiry trap"}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services"), "rewrite": better})
    wf_skills_run.assign(run, [w])
    assert [f for f, _ in asked] == [wf_skills.ASSIGN_FMT, wf_skills.REWRITE_FMT] and "expire after an hour" in asked[1][1]
    assert wf_skills.read("paged-services")["version"] == 2 and w["how"]["skills"] == ["paged-services v2 (provisional)"]
    build(run, w)
    assert "start again from the first page" in prompts[0]
    assert [u["version"] for u in wf_skills.uses("paged-services")] == [1, 2]


def test_an_error_in_the_skills_never_fails_the_build(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    monkeypatch.setattr(wf_skills, "handout", lambda *a, **k: 1 / 0)
    build(run, w)
    assert w["status"] == "done" and "SKILLS FOR YOUR WORKFLOW" not in prompts[0]
    assert any("skills" in str(m.get("text", "")) and m.get("warning") for m in run.chat)


def test_registration_asks_once_for_the_batch_and_only_about_builders(sort_run, monkeypatch, on):
    """Through j2.py's own _register: the script has a real run (no builder's brief to add to), so only the test's workflow and the
    run notes are asked about (P188, D672: the run notes register), and only the one the answer names gets a skill."""
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    wf_skills.save("paged-services", DESC, BODY)
    make, real = sort_run
    run, asked = make(), []

    def call(fn, fmt, prompt, mock, **kw):
        asked.append((fn, fmt, prompt))
        return {"say": "W-2 gets one.", "workflows": [{"id": "W-2", "needs": [{"need": "paging", "skill": "paged-services"}]},
                                                      {"id": "W-1", "needs": [{"need": "not asked about", "skill": "paged-services"}]}]}
    run.call = call
    reg, refused, _ = run._register(sort_proposals(real))
    assert [w["id"] for w in reg] == ["W-1", "W-2", "W-3"] and not refused
    (fn, fmt, prompt), = asked
    views = json.loads(prompt.split("WORKFLOWS: ", 1)[1].split("\nLIBRARY", 1)[0])
    assert fn == "adaptation" and fmt == wf_skills.ASSIGN_FMT and [v["id"] for v in views] == ["W-2", "W-3"]
    assert sorted(p.name for p in (Path(run.dir) / "workflow_skills").iterdir()) == ["W-2.json"]
    assert any("Skills for the new workflows. W-2: paged-services v1 (provisional, library)." in str(m.get("text")) for m in run.chat)


def test_registration_with_the_switch_off_asks_nothing(sort_run, monkeypatch, lib):
    monkeypatch.setenv("J2_AGENT_TOOLS", "1")
    wf_skills.save("paged-services", DESC, BODY, lib=str(lib))
    make, real = sort_run
    run = make()
    run.call = lambda *a, **k: 1 / 0
    reg, refused, _ = run._register(sort_proposals(real))
    assert len(reg) == 3 and not (Path(run.dir) / "workflow_skills").exists()


def test_a_follow_up_run_keeps_what_its_builders_were_given():
    assert "workflow_skills" in rehydrate.RUN_TREES


def test_a_correction_the_lint_refuses_is_asked_for_once_not_at_every_pick(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    wf_skills.record_use("paged-services", 1, True, notes=["Say that the token can expire after an hour."])
    bad = {"description": DESC, "body": "too short", "changed": "cut it down"}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": [pick("paged-services"), pick("paged-services")], "rewrite": bad})
    wf_skills_run.assign(run, [w])
    R = wf_skills.REWRITE_FMT      # D764: a refused correction is sent back once with its faults, as a draft is
    assert [f for f, _ in asked] == [wf_skills.ASSIGN_FMT, R, R] and wf_skills.read("paged-services")["version"] == 1
    assert "YOUR SKILL WAS REFUSED" in asked[2][1]
    assert w["how"]["skills"] == ["paged-services v1 (provisional)"], "the skill is still given, as it was"
    wf_skills_run.assign(run, [w])
    assert [f for f, _ in asked] == [wf_skills.ASSIGN_FMT, R, R, wf_skills.ASSIGN_FMT], "no second correction of the same version"


def test_a_refused_correction_sent_back_once_keeps_the_lesson_d764(j2ft, tmp_path, monkeypatch, on):
    """D764 (R-105): pulse-slack-27 and -28 lost a builder's lesson when the correction was over the length limit: it is now sent back once."""
    wf_skills.save("paged-services", DESC, BODY)
    wf_skills.record_use("paged-services", 1, True, notes=["Say that the token can expire after an hour."])
    bad = {"description": DESC, "body": "too short", "changed": "cut it down"}
    better = {"description": DESC, "body": BODY + "- A token can expire after an hour: start again from the first page.\n",
              "changed": "added the expiry trap"}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services"), "rewrite": [bad, better]})
    wf_skills_run.assign(run, [w])
    assert [f for f, _ in asked] == [wf_skills.ASSIGN_FMT, wf_skills.REWRITE_FMT, wf_skills.REWRITE_FMT]
    assert wf_skills.read("paged-services")["version"] == 2 and w["how"]["skills"] == ["paged-services v2 (provisional)"]


def test_the_sources_are_not_read_when_the_library_covers_every_need(j2ft, tmp_path, monkeypatch, on):
    """F11 of review round 1."""
    wf_skills.save("paged-services", DESC, BODY)
    os.makedirs(wf_skills.root(), exist_ok=True)
    (Path(wf_skills.root()) / "settings.json").write_text(json.dumps({"sources": [{"name": "local", "kind": "folder", "path": "x"}]}), encoding="utf-8")
    monkeypatch.setattr(wf_skills, "candidates", lambda *a, **k: 1 / 0)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    assert len(asked) == 1 and w["how"]["skills"] == ["paged-services v1 (provisional)"]


def test_a_build_that_reuses_files_without_a_builder_call_records_no_use(j2ft, tmp_path, monkeypatch, on):
    """F3 of review round 1: the brief was made, but no builder read it."""
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    wf_skills_run.brief(run, w, "TASK", {"tools": ["Write"], "cwd": str(tmp_path)})
    wf_skills_run.settle(run, w, {}, True, 1)      # no builder call came back after the brief
    assert wf_skills.uses("paged-services") == [] and w["how"]["skills"] == [], "Runs on names no skill no builder read (round 3 F3)"
    run.calls += 1
    run.call_log.append({"id": run.calls, "fn": "adaptation"})      # another function's call is not the builder's
    wf_skills_run.settle(run, w, {}, True, 1)
    assert wf_skills.uses("paged-services") == []
    run.calls += 1
    run.call_log.append({"id": run.calls, "fn": "W-1"})      # W-1's builder answered
    wf_skills_run.settle(run, w, {}, True, 1)
    assert len(wf_skills.uses("paged-services")) == 1


def test_a_build_without_tools_keeps_no_replay(j2ft, tmp_path, monkeypatch, on):
    """F5 of review round 1: a plain build cannot be built again by a test, so it leaves none."""
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    out = wf_skills_run.brief(run, w, "TASK", {"cwd": str(tmp_path), "max_files": 5})
    assert BODY.strip() in out and wf_skills_run.record(run, "W-1")["replay"] is None



def test_a_source_pick_goes_only_to_the_need_it_was_named_for(j2ft, tmp_path, monkeypatch, on):
    """Round 2 F5: the reply leaves the first need open and covers the second; the first stays open."""
    src = tmp_path / "source" / "caption-review"
    src.mkdir(parents=True)
    (src / "SKILL.md").write_text(wf_skills.render("caption-review", "How to review captions. Use when a builder writes captions.", BODY), encoding="utf-8")
    os.makedirs(wf_skills.root(), exist_ok=True)
    (Path(wf_skills.root()) / "settings.json").write_text(json.dumps({"sources": [{"name": "local", "kind": "folder", "path": str(tmp_path / "source")}],
                                                                       "draft": {"enabled": False}}), encoding="utf-8")
    two = {"say": "s", "workflows": [{"id": "W-1", "needs": [{"need": "validate dates", "skill": None}, {"need": "order captions", "skill": None}]}]}
    picked = {"say": "s", "workflows": [{"id": "W-1", "needs": [{"need": "validate dates", "skill": None}, {"need": "order captions", "skill": "caption-review"}]}]}
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": [two, picked]})
    wf_skills_run.assign(run, [w])
    rec = wf_skills_run.record(run, "W-1")
    assert [(g["need"], g["name"]) for g in rec["skills"]] == [("order captions", "caption-review")] and rec["unmet"] == ["validate dates"]


def test_runs_on_names_what_the_builder_was_given(j2ft, tmp_path, monkeypatch, on):
    """Round 2 F11: v2 arrives after registration; then the skill is dropped."""
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    wf_skills.save("paged-services", DESC, BODY + "- Another.\n")
    wf_skills_run.brief(run, w, "TASK", {"tools": ["Write"], "cwd": str(tmp_path)})
    assert w["how"]["skills"] == ["paged-services v2 (provisional)"]
    wf_skills.drop("paged-services", "x")
    wf_skills_run.brief(run, w, "TASK", {"tools": ["Write"], "cwd": str(tmp_path)})
    assert w["how"]["skills"] == []


def test_a_need_the_cleaning_check_refuses_is_held_back(j2ft, tmp_path, monkeypatch, on):
    """Round 2 F4."""
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services", need="ask someone@realcompany.io how to page")})
    wf_skills_run.assign(run, [w])
    assert wf_skills_run.record(run, "W-1")["skills"][0]["need"] == wf_skills_run.HELD


def test_a_builder_call_that_never_answered_is_no_use(j2ft, tmp_path, monkeypatch, on):
    """Round 5 F2: the connector refused every builder call, so no builder read the skill: the trial records nothing."""
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, replies=[RuntimeError("the connector refused the request")],
                                   adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    build(run, w)
    assert w["status"] == "failed" and prompts, "the builder was asked and never answered"
    assert wf_skills.uses("paged-services") == [] and wf_skills.read("paged-services")["status"] == wf_skills.PROVISIONAL
    assert w["how"]["skills"] == [], "Runs on names no skill a builder never read"


def test_one_answered_call_after_a_refused_one_is_a_use(j2ft, tmp_path, monkeypatch, on):
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, replies=[RuntimeError("stopped"), {}],
                                   adaptation={"assign": pick("paged-services")})
    wf_skills_run.assign(run, [w])
    build(run, w)
    use, = wf_skills.uses("paged-services")
    assert w["status"] == "done" and use["passed"] is True and len(prompts) == 2


def test_the_replay_keeps_the_input_copies_where_the_builder_read_them(j2ft, tmp_path, monkeypatch, on):
    """Round 5 F1: the builder is given the run's inputs/ folder beside its own; the replay keeps it, and each arm of the test finds it
    at the same place relative to its folder."""
    from sutra_app.engine import wf_skills_promote as P
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})
    inputs = Path(run.dir) / "inputs"
    inputs.mkdir(parents=True, exist_ok=True)
    (inputs / "mail.csv").write_text("id,subject\n1,hello\n", encoding="utf-8")
    monkeypatch.setattr(run, "_input_copies", lambda: str(inputs))
    wf_skills_run.assign(run, [w])
    build(run, w)
    assert f"{os.path.relpath(str(inputs), run._out_dir())}/" in prompts[0], "the builder's task names the copies by their place relative to its folder"
    rel = os.path.relpath(str(inputs), run._out_dir()).replace(os.sep, "/")
    use, = wf_skills.uses("paged-services")
    replay = wf_skills.read_replay(use["replay"])
    assert [r for r, _ in replay["extras"]] == [rel] and replay["before"] is not None
    wf_skills.record_use("paged-services", 1, True)      # ready: two uses
    seen = []

    def arm(task, folder, tools, root):
        seen.append([os.path.normpath(os.path.join(folder, rel)) == os.path.normpath(x) and (Path(x) / "mail.csv").is_file()
                     for x in tools["extra"]])
        (Path(folder) / "notes").mkdir(exist_ok=True)
        (Path(folder) / "notes" / "W-1.md").write_text("# Messages\n")
    P.promote("paged-services", build=arm, judge=lambda t: {"better": "same"}, log=lambda s: None)
    assert seen == [[True], [True]], "both arms read the same input copies, at the place the task names"


def test_the_replay_is_the_folder_the_first_builder_call_saw_after_a_reuse(j2ft, tmp_path, monkeypatch, on):
    """Round 5 F1: a reused build whose checks fail is fixed by a builder call; the replay keeps the reused files that builder saw."""
    wf_skills.save("paged-services", DESC, BODY)
    run, w, prompts, asked = a_run(j2ft, tmp_path, monkeypatch, adaptation={"assign": pick("paged-services")})

    def reuse(wf, cwd):
        Path(cwd, "reused.txt").write_text("from an earlier run\n", encoding="utf-8")
        return "j2-20261201-100000-1"
    monkeypatch.setattr(run, "_reuse_folder", reuse)
    monkeypatch.setattr(run, "_env_install", lambda *a: None)
    wf_skills_run.assign(run, [w])
    build(run, w)
    use, = wf_skills.uses("paged-services")
    assert (Path(wf_skills.read_replay(use["replay"])["before"]) / "reused.txt").is_file()
