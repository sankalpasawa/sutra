"""Continuing a finished run (work package E1, patch P11, engine design 4.8, S1-contracts-12): a follow-up after Done is a new
run whose `J2Run` is brought back from the old folder by `rehydrate`, or a fresh run when the old one cannot be continued.
J2 runs in mock mode with its Chrome checks faked (as J2's own `--fast` flow does).
D840: the Brew Lab run builds on the one path (the offline team names its deliverable "product" and writes the folder product/; no site/vN
versions); a run saved as a website still continues as a page."""
import contextlib
import hashlib
import importlib
import itertools
import json
import os
import shutil
import sys
import time
from pathlib import Path

import pytest

ENGINE = "sutra_app.engine"
J2_MODULES = ("j2", "j2_agent", "j2_agent_models", "j2_agent_views", "j2_artifact_models", "j2_artifacts", "j2_board", "j2_change",
              "j2_check", "j2_map", "j2_realization", "j2_rules", "j2_schema", "j2_send", "j2_story", "j2_studio", "j2_template_lib",
              "j2_types", "rehydrate")
BREW_LAB = ("A one-page website for Brew Lab, a small specialty coffee shop in Indiranagar, Bengaluru. Visitors should "
            "see the menu with prices, the opening hours, and where to find us, and be able to pre-order a coffee for "
            "pickup. It should feel warm and modern and work well on a phone. Include a section about our beans and the "
            "farms they come from, and a simple loyalty-card explainer (buy 9, get the 10th free).")
VAGUE = ["a website for my cafe",
         "It's called Little Fig, in Koramangala, Bengaluru. Visitors should see our menu with prices, opening hours and "
         "where to find us. Cozy and simple, and it must work on phones.",
         "Option 2: skip the stories, keep the reserve for fixes."]
CHANGE = "Add a section for visiting hours"
HOST_SENTINELS = {"task.json": '{"host": "task"}', "settings.json": '{"host": "settings"}', "events.jsonl": '{"t": "host"}\n',
                  "inbox.jsonl": '{"n": 1}\n', "trace.jsonl": '{"seq": 1}\n'}


def fake_check(j2_check, html):
    st = j2_check.static_checks(html)
    return {"available": True, **st, "phone": {"width": 360, "overflow_px": 0}, "desktop": {"width": 1280, "overflow_px": 0},
            "js_errors": [], "design": {}, "form_results": [{"index": i + 1, "has_submit": True, "submitted": True, "invalid": [],
                                                           "errors_during": [], "ok": True} for i in range(st["forms"])]}


@contextlib.contextmanager
def fresh_j2(base: Path):
    from sutra_app.engine import llm
    package = importlib.import_module(ENGINE)
    saved = {name: (sys.modules.pop(f"{ENGINE}.{name}", None), package.__dict__.pop(name, None)) for name in J2_MODULES}
    with pytest.MonkeyPatch.context() as mp:
        for name in list(os.environ):
            if name.startswith(("J2_", "STUDIO_")):
                mp.delenv(name)
        for key, value in {"STUDIO_MOCK": "1", "J2_MEMORY": "0", "J2_REALIZATION": "0", "J2_MEMORY_FILE": base / "lessons.jsonl",
                           "J2_PLAYBOOK_FILE": base / "playbooks.jsonl", "J2_RUNS_DIR": base / "runs",
                           "J2_LIBRARY_DIR": base / "library"}.items():
            mp.setenv(key, str(value))
        mp.setattr(llm, "MOCK", True)
        try:
            mod = importlib.import_module(f"{ENGINE}.j2")
            mod.j2_check.find_chrome = lambda: None
            mod.j2_check.tap_targets = lambda html, selector, min_px=44: {"available": True, "roots": 1, "checked": 0,
                                                                          "small_count": 0, "small": []}
            mod.j2_check.check = lambda html: fake_check(mod.j2_check, html)
            yield mod
        finally:
            for name, (old, attr) in saved.items():
                sys.modules.pop(f"{ENGINE}.{name}", None)
                package.__dict__.pop(name, None)
                if old is not None:
                    sys.modules[f"{ENGINE}.{name}"] = old
                if attr is not None:
                    package.__dict__[name] = attr


@pytest.fixture(scope="module")
def j2(tmp_path_factory):
    with fresh_j2(tmp_path_factory.mktemp("j2-env")) as mod:
        yield mod


@pytest.fixture(autouse=True)
def mock_mode(llm_reset):
    llm_reset.configure(mock=True)
    return llm_reset


@pytest.fixture
def new_run(j2, tmp_path):
    """A fresh J2Run in a new run folder that holds the files the host makes (task.json and friends)."""
    counter = itertools.count(1)

    def make(host_files=True, **kw):
        folder = tmp_path / "runs" / f"j2-20261104-1000{next(counter):02d}-7f3a"
        folder.mkdir(parents=True)
        if host_files:
            for name, text in HOST_SENTINELS.items():
                (folder / name).write_text(text)
        return j2.J2Run(run_dir=folder, **kw)
    return make


def say(run, text, timeout=60.0):
    assert run.user_says(text) is True
    deadline = time.time() + timeout
    while run.status != "waiting":
        assert time.time() < deadline, "the run did not stop"
        time.sleep(0.003)
    stable(run)


def stable(run, timeout=30.0):
    """What the host does at a run end (D179): J2's reviewer thread writes `report.json`, `report.md` and `artifacts.json` once more after the
    run is `waiting`; wait for it, so a test that compares a finished folder with itself later compares a folder nothing writes to."""
    thread = getattr(run, "review_thread", None)
    if thread is not None:
        thread.join(timeout)
        assert not thread.is_alive(), "the reviewer did not finish"


def tree_sha(folder: Path) -> dict:
    return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(Path(folder).rglob("*")) if p.is_file()}


def lines(folder: Path, name: str) -> list:
    return [json.loads(x) for x in (Path(folder) / name).read_text(encoding="utf-8").splitlines() if x.strip()]      # D840: the one path's records hold non-ASCII text


def deliverable(folder) -> str:
    """D840: the name of the run's deliverable (deliverables.json); the one path writes its files into the folder of that name."""
    return json.loads((Path(folder) / "deliverables.json").read_text(encoding="utf-8"))["deliverables"][0]


def saved_versions(folder) -> int:
    """The page or document versions a run saved in site/ (what rehydrate brings back as `sites`); the one path's folder saves none (D840)."""
    return len([f for f in (Path(folder) / "site").glob("v*.*")]) if (Path(folder) / "site").is_dir() else 0


@pytest.fixture
def finished(new_run):
    """A finished classic Brew Lab run (realization off). D840: on the one path."""
    run = new_run()
    say(run, BREW_LAB)
    assert run.outcome.startswith("Done")
    return run


@pytest.fixture
def source(finished, tmp_path):
    """A copy of the finished run's folder that a test may damage."""
    copy = tmp_path / "source" / "j2-20261104-090000-0000"
    shutil.copytree(finished.dir, copy)
    return copy


def test_a_restored_workflow_can_be_built_in_a_new_process(j2, source, new_run, monkeypatch):
    """D885: a real Continue is a new process, whose registry of agents holds only the functions. A workflow the earlier run left
    registered crashed the run (KeyError: 'W-3') when Priority spoke to its builder."""
    for registry in (j2.NAMES, j2.ROUTES):
        for agent in [a for a in registry if j2.is_wf_agent(a)]:
            monkeypatch.delitem(registry, agent)
    run = new_run()
    importlib.import_module(f"{ENGINE}.rehydrate").rehydrate(run, source)
    ids = [w["id"] for w in run.workflows]
    assert ids and all(j2.NAMES.get(i) == f"{i} Builder" and j2.ROUTES.get(i) == ("coordination",) for i in ids)
    run._say("priority", "Envelope check: within limits. Runs now.", ids[0], None, auto=True)
    assert run.chat[-1]["text"].startswith(f"@{ids[0]} Builder")


# ---- (1) the classic path ----------------------------------------------------------------------------------------------
def test_a_classic_follow_up_reaches_done_with_one_more_workflow(j2, finished, new_run):
    before = tree_sha(Path(finished.dir))
    follow = new_run()
    info = follow.rehydrate(finished.dir)
    assert info == {"source": os.path.basename(finished.dir), "files": info["files"], "messages": len(finished.chat),
                    "workflows": len(finished.workflows), "sites": len(finished.sites), "realization": False}      # D776: a folder run keeps the version it had
    assert follow.done and follow.status == "waiting" and follow.outcome == finished.outcome
    say(follow, CHANGE)
    assert follow.outcome.startswith("Done"), follow.outcome
    assert len(follow.workflows) == len(finished.workflows) + 1 and len(follow.sites) > info["sites"]
    assert follow.chat[:len(finished.chat)] == finished.chat, "the old chat is the start of the new one"
    change = follow.chat[len(finished.chat)]
    assert change["who"] == "user" and change["text"] == CHANGE and change["change"] is True
    assert follow.feedback is None or follow.feedback == CHANGE
    summary = json.loads((Path(follow.dir) / "summary.json").read_text())
    assert summary["status"] == "done" and summary["change_requests"] == [CHANGE]
    assert tree_sha(Path(finished.dir)) == before, "the old folder is never written again"


def test_the_files_are_copied_and_the_hosts_own_are_not(j2, finished, new_run):
    for name in ("task.json", "settings.json", "events.jsonl", "inbox.jsonl", "trace.jsonl", "snapshot.json", "live.json", "export.json"):
        (Path(finished.dir) / name).write_text("OLD RUN'S " + name)
    (Path(finished.dir) / ".hidden.json").write_text("{}")
    (Path(finished.dir) / "upstream").mkdir()
    (Path(finished.dir) / "upstream" / "x.json").write_text("{}")
    follow = new_run()
    follow.rehydrate(finished.dir)
    new = tree_sha(Path(follow.dir))
    old = tree_sha(Path(finished.dir))
    for name, text in HOST_SENTINELS.items():
        assert (Path(follow.dir) / name).read_text() == text, f"{name} belongs to the new run"
    for gone in ("snapshot.json", "live.json", "export.json", ".hidden.json", "upstream/x.json", "report.md"):
        assert gone not in new, gone
    assert "summary.json" not in new, "D896: how the earlier run ended is no word about this one, which may be ended hard before it writes its own"
    for name in ("chat.jsonl", "calls.jsonl", "receipts.jsonl", "goal.json", "workflows.json", "audits.json",
                 "deliverables.json"):      # D627: no run writes style.json now; D840: nor sections.json or site/ on the one path
        assert new[name] == old[name], f"{name} is copied byte for byte"
    made = [n for n in old if n.startswith(deliverable(finished.dir) + "/")]      # D840: the deliverable's folder, where site/ was
    assert made and all(new.get(n) == old[n] for n in made), made
    assert not any(n.startswith("upstream/") for n in new)


def test_calls_and_chat_continue_where_the_old_run_stopped(j2, finished, new_run):
    follow = new_run()
    follow.rehydrate(finished.dir)
    logged = len(lines(finished.dir, "calls.jsonl"))
    # the reviewer's call is counted after summary.json is written (and J2 does not log it), so the summary is one short
    assert follow.calls == json.loads((Path(finished.dir) / "summary.json").read_text())["ai_calls"] == finished.calls - 1
    assert follow.cycle == finished.cycle and (follow.spent, follow.budget) == (finished.spent, finished.budget)
    start = follow.calls
    say(follow, CHANGE)
    ids = [r["id"] for r in lines(follow.dir, "calls.jsonl")]
    assert ids == sorted(set(ids)) and ids[logged] == start + 1, "call ids continue, none repeats"
    chat = lines(follow.dir, "chat.jsonl")
    assert chat[0]["meta"] is True and [m["id"] for m in chat[1:]] == list(range(1, len(follow.chat) + 1))
    assert follow.request == BREW_LAB and follow.stamped is True


def test_rehydrate_sets_exactly_the_listed_attributes(j2, finished, new_run):
    from sutra_app.engine import rehydrate as R
    follow = new_run()
    before = dict(vars(follow))
    follow.rehydrate(finished.dir)
    after = vars(follow)
    changed = {k for k in after if after[k] is not before.get(k) and after[k] != before.get(k)}
    assert changed <= set(R.RESTORED) | set(R.RESTORED_TYPE) \
        and {"chat", "goal", "workflows", "done", "status", "outcome", "request"} <= changed      # D841: no auto_pick (auto reuse went)      # D840: no `sites`, the one path saves no site/vN
    assert not (set(R.RESTORED_REALIZATION) & changed), "no realization.json: no real*"
    assert set(after) == set(before), "no attribute was added"


def test_decisions_and_the_answered_questions_come_back(j2, finished, source, new_run):
    """D840: the one path's offline team asks the vague brief no questions, so the two answers are written into the saved run's summary
    (questions_to_user, where a run records every Requester answer to Identity) as the run would have."""
    asked = [{"kind": "question", "asked": ["What is the cafe called?"], "answer": "Little Fig"},
             {"kind": "limit", "asked": ["Keep going or finish as it is?"], "answer": "1", "picked": "Keep going"}]
    edit_json(source / "summary.json", questions_to_user=asked)
    follow = new_run()
    follow.rehydrate(source)
    conflicts = json.loads((source / "conflicts.json").read_text(encoding="utf-8")) if (source / "conflicts.json").exists() else []
    assert follow.decisions == asked and follow.conflicts == conflicts
    say(follow, CHANGE)
    assert follow.outcome.startswith("Done") and len(follow.workflows) >= len(finished.workflows)


def test_a_board_recheck_in_audits_json_is_not_an_audit(j2, source, new_run):
    audits = json.loads((source / "audits.json").read_text())
    (source / "audits.json").write_text(json.dumps(audits + [{"kind": "recheck", "trigger": "Q-1"}]))
    follow = new_run()
    follow.rehydrate(source)
    assert len(follow.audits) == len(audits) and all(a.get("kind") != "recheck" for a in follow.audits)


def test_files_that_a_run_may_lack_are_optional(j2, source, new_run):
    for name in ("sections.json", "style.json", "conflicts.json", "audits.json", "receipts.jsonl", "calls.jsonl"):
        (source / name).unlink(missing_ok=True)      # D627: a run made since writes no style.json; one made before may
    follow = new_run()
    follow.rehydrate(source)
    assert follow.sections == {} and follow.conflicts == [] and follow.audits == [] and follow.receipts == []
    assert follow.calls == json.loads((source / "summary.json").read_text())["ai_calls"]


def test_the_call_counter_never_falls_behind_calls_jsonl(j2, source, new_run):
    summary = json.loads((source / "summary.json").read_text())
    summary["ai_calls"] = 2
    (source / "summary.json").write_text(json.dumps(summary))
    follow = new_run()
    follow.rehydrate(source)
    assert follow.calls == max(r["id"] for r in lines(source, "calls.jsonl")) > 2


def test_links_in_the_old_folder_are_not_followed(j2, source, new_run, tmp_path):
    outside = tmp_path / "secret.txt"
    outside.write_text("secret")
    folder = deliverable(source)      # D840: the deliverable's folder, where site/ was
    os.symlink(outside, source / folder / "evil.html")
    os.symlink(outside, source / "evil.json")
    follow = new_run()
    follow.rehydrate(source)
    assert not (Path(follow.dir) / folder / "evil.html").exists() and not (Path(follow.dir) / "evil.json").exists()


def test_a_source_that_is_a_link_is_refused(j2, source, new_run, tmp_path):
    link = tmp_path / "link"
    os.symlink(source, link)
    from sutra_app.engine.rehydrate import RehydrateRefused
    with pytest.raises(RehydrateRefused, match="folder is not there"):
        new_run().rehydrate(link)


# ---- (2) realization on, with an Adaptation reply that carries estimated_resources.money ------------------------------
def money_port():
    """A ScriptedPort whose Adaptation replies carry estimated_resources.money, as a real Adaptation's do."""
    from sutra_app.engine.llm import ScriptedPort

    class MoneyPort(ScriptedPort):
        def complete(self, req, on_progress=None):
            inner = req.scripted
            if req.tag.function == "adaptation" and inner is not None:
                def scripted():
                    text = inner()
                    try:
                        data = json.loads(text)
                    except ValueError:
                        return text
                    for w in data.get("workflows") or []:
                        if isinstance(w, dict) and "estimated_resources" not in w:
                            w["estimated_resources"] = {"money": 10, "calls": 2, "time_minutes": 5}
                    return json.dumps(data)
                req = req.model_copy(update={"scripted": scripted})
            return super().complete(req, on_progress)
    return MoneyPort()


@pytest.fixture
def realized(new_run, monkeypatch):
    monkeypatch.setenv("J2_REALIZATION", "1")
    run = new_run()
    say(run, BREW_LAB)
    assert run.outcome.startswith("Done") and run.real is not None
    return run


def test_a_follow_up_with_realization_on_reaches_done_when_adaptation_estimates_the_money(j2, realized, new_run, mock_mode):
    mock_mode.configure(money_port(), mock=True)
    follow = new_run()
    info = follow.rehydrate(realized.dir)
    assert info["realization"] is True and (Path(follow.dir) / "realization.json").is_file()
    assert follow.real == json.loads((Path(realized.dir) / "realization.json").read_text())
    assert "real_base" not in vars(follow), "D841: the change planner that diffed against it went"
    assert follow.real_asked is True and "applied" not in follow.real_summary and follow.real_summary["proposal_brief"]
    say(follow, CHANGE)
    assert follow.outcome.startswith("Done") and follow.paused is None, follow.outcome
    assert len(follow.workflows) == len(realized.workflows) + 1


def test_the_realization_follow_up_ends_as_it_does_without_rehydrate(j2, realized, new_run):
    """The control: a change after Done, with realization on (no rate card), ends the same rehydrated and in the same process. D840: the
    mock's change row carries its estimate now, so neither is refused for "its cost is 0" (that was the mock's fault, not rehydrate's)."""
    follow = new_run()
    follow.rehydrate(realized.dir)
    say(follow, CHANGE)
    same_process = realized
    say(same_process, CHANGE)
    for run in (follow, same_process):
        assert not any("its cost is 0" in m["text"] for m in run.chat if m["who"] == "system"), run.outcome
    assert follow.outcome.split(":")[0] == same_process.outcome.split(":")[0], (follow.outcome, same_process.outcome)


# ---- (4) refusals -------------------------------------------------------------------------------------------------------
def refused(run, source):
    from sutra_app.engine.rehydrate import RehydrateRefused
    before = dict(vars(run)), sorted(os.listdir(run.dir))
    with pytest.raises(RehydrateRefused) as caught:
        run.rehydrate(source)
    assert (dict(vars(run)), sorted(os.listdir(run.dir))) == before, "a refusal changes nothing"
    return caught.value.reason


def edit_json(path: Path, **changes):
    data = json.loads(path.read_text())
    data.update(changes)
    path.write_text(json.dumps(data))


QUESTION = "@Requester One thing first.\nWhere are you?"
# what a run publishes while it works (`views.live_state`), with other numbers than the summary of the run it may have gone on from
AT_WORK = {"status": "running", "paused": None, "outcome": None, "output": "product", "spent": 77, "budget": 1300, "cycle": 4, "versions": 3, "calls": 900}


def ended_hard(source, **shown):
    """The folder as a power cut leaves it: what the run published last, a question that was answered, and a line that was cut off while it was written."""
    (source / "snapshot.json").write_text(json.dumps({**AT_WORK, **shown}))
    with open(source / "chat.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps({"id": 900, "who": "identity", "text": QUESTION, "pause": "info"}) + "\n")
        f.write(json.dumps({"id": 901, "who": "user", "text": "Indiranagar"}) + "\n")
        f.write('{"id": 902, "who": "sys')


@pytest.mark.parametrize("summary", ["none", "of the run before"])
def test_a_run_that_was_ended_hard_goes_on_from_what_it_left(j2, source, new_run, summary):
    """D896: it wrote no summary. Beside a run that had gone on from another lies the summary of that one, which says nothing about this one."""
    built = [w["id"] for w in json.loads((source / "workflows.json").read_text(encoding="utf-8")) if w["status"] == "done"]
    if summary == "none":
        (source / "summary.json").unlink()
    ended_hard(source)
    follow = new_run()
    follow.rehydrate(source)
    assert (follow.spent, follow.budget, follow.cycle, follow.calls) == (77, 1300, 4, 900)
    assert follow.outcome.startswith("Crashed") and follow.request == BREW_LAB and follow.output == "product"
    assert follow.decisions == [{"kind": "info", "asked": [QUESTION], "answer": "Indiranagar"}]
    say(follow, CHANGE)
    assert follow.outcome.startswith("Done")
    assert built and built == [w["id"] for w in follow.workflows if w["status"] == "done"][:len(built)], "what was built stays, under its name"
    assert CHANGE in [row.get("text") for row in lines(follow.dir, "chat.jsonl")], "the line that was cut off is gone, and the next one stands on its own"


@pytest.mark.parametrize("name", ["goal.json", "workflows.json", "audits.json", "conflicts.json"])
def test_half_a_file_of_a_run_that_was_ended_hard_is_mended_from_what_it_showed_last(j2, source, new_run, name):
    """D896: J2 writes these files into the old ones, so the end can come in the middle of one."""
    text = (source / name).read_text(encoding="utf-8") if (source / name).is_file() else "[]"
    ended_hard(source, **{Path(name).stem: json.loads(text)})
    (source / name).write_text(text[:len(text) // 2 or 1], encoding="utf-8")
    follow = new_run()
    follow.rehydrate(source)
    assert json.loads((Path(follow.dir) / name).read_text(encoding="utf-8")) == json.loads(text), "and the new run has it whole"
    assert (source / name).read_text(encoding="utf-8") == text[:len(text) // 2 or 1], "nothing is written into the old folder"


@pytest.mark.parametrize("ended", [False, True])
def test_a_run_goes_on_without_what_the_power_cut_left_as_zeros(j2, source, new_run, ended):
    """D896: the summary was never written, or a moment before the cut, and what the run showed last is the file that is written most often. The plan still names what is made;
    the record of how it was judged is not needed."""
    (source / "summary.json").unlink()
    for name in ("snapshot.json", "realization.json", *(["summary.json"] if ended else [])):
        (source / name).write_bytes(bytes(400))
    built = [w["id"] for w in json.loads((source / "workflows.json").read_text(encoding="utf-8")) if w["status"] == "done"]
    follow = new_run()
    assert follow.rehydrate(source)["realization"] is False
    assert follow.output == "product" and [w["id"] for w in follow.workflows if w["status"] == "done"] == built != []


def test_half_a_plan_that_was_never_shown_is_refused(j2, source, new_run):
    ended_hard(source, workflows=[])
    (source / "workflows.json").write_text('[{"id": "W-1"', encoding="utf-8")
    assert refused(new_run(), source) == "workflows.json cannot be read"


@pytest.mark.parametrize("name", ["chat.jsonl", "calls.jsonl", "receipts.jsonl"])
def test_a_line_that_was_cut_off_inside_of_a_letter_is_left_out(j2, source, new_run, name):
    """D896: "é" has two bytes, a letter of Hindi or Japanese three."""
    before = len(lines(source, name))
    with open(source / name, "ab") as f:
        f.write('{"id": 903, "text": "café'.encode()[:-1])
    follow = new_run()
    follow.rehydrate(source)
    assert len(lines(follow.dir, name)) == before
    assert len(j2._jsonl(str(source), name)) == before, "the page of the earlier run and the list of the team's runs read it with this"


def test_the_files_of_a_run_that_was_cut_off_inside_of_a_letter_are_listed_as_before(j2, source):
    """P326 (D896): the list of its files, the button that downloads them all and the place of a file read these records."""
    from sutra_app.engine import j2_artifacts, j2_map
    def listed():
        return j2_artifacts.listing(str(source)), j2_artifacts.groups(str(source), j2_map.build(str(source)))
    whole = listed()
    for name in ("receipts.jsonl", "workflow_artifacts.jsonl"):
        assert (source / name).is_file()
        with open(source / name, "ab") as f:
            f.write('{"id": 903, "text": "café'.encode()[:-1])
    assert whole[0] and listed() == whole


def test_a_run_that_was_ended_while_it_waited_for_an_answer_goes_on_too(j2, source, new_run):
    (source / "summary.json").unlink()
    ended_hard(source, status="waiting", paused={"kind": "info"}, outcome="Paused: Identity is waiting on the Requester (facts).")
    follow = new_run()
    follow.rehydrate(source)
    assert follow.outcome.startswith("Crashed") and follow.paused is None and follow.done


def test_a_run_that_ended_by_itself_is_told_by_its_summary(j2, source, new_run):
    """What it published last says that it was over: nothing stands in for the summary."""
    (source / "snapshot.json").write_text(json.dumps({**AT_WORK, "status": "waiting", "outcome": "Done: all of it."}))
    kept = json.loads((source / "summary.json").read_text(encoding="utf-8"))
    follow = new_run()
    follow.rehydrate(source)
    assert (follow.spent, follow.budget, follow.outcome) == (kept["budget"]["used"], kept["budget"]["granted"], kept["outcome"])


def test_a_run_that_was_ended_hard_before_it_had_a_plan_is_refused_in_its_own_words(j2, source, new_run):
    (source / "summary.json").unlink()
    (source / "workflows.json").unlink()
    ended_hard(source)
    assert refused(new_run(), source) == "the earlier run has no workflows (workflows.json)"


@pytest.mark.parametrize("status,reason", [("running", "the earlier run did not finish (running)"),
                                           ("", "the earlier run did not finish (no status)")])
def test_a_source_that_has_not_ended_is_refused(j2, source, new_run, status, reason):
    edit_json(source / "summary.json", status=status)
    assert refused(new_run(), source) == reason


@pytest.mark.parametrize("status", ["stopped", "crashed"])
def test_a_stopped_or_crashed_source_is_continued_by_continue_and_by_a_follow_up_alike(j2, source, new_run, status):      # D694, D787
    from sutra_app.engine.rehydrate import resuming_line
    edit_json(source / "summary.json", status=status, outcome="Crashed: NodeCapReached: this step ran out of time")
    follow = new_run()
    follow.rehydrate(source)
    assert follow.done and follow.goal and follow.workflows and follow.outcome.startswith("Crashed")
    assert resuming_line("j2-1").startswith("Continuing run j2-1, which stopped before it finished")


def test_a_workflow_the_crash_left_running_waits_again(j2, source, new_run):      # D887: horse run, 25 Dec: W-15 showed running all through the continued run
    edit_json(source / "summary.json", status="crashed")
    rows = json.loads((source / "workflows.json").read_text())
    rows[0]["status"] = "running"
    (source / "workflows.json").write_text(json.dumps(rows))
    follow = new_run()
    follow.rehydrate(source)
    assert follow.workflows[0]["status"] == "registered"


def test_a_stopped_source_with_no_charter_is_refused_in_its_own_words(j2, source, new_run):      # D787: the host then looks further back
    edit_json(source / "summary.json", status="stopped")
    (source / "goal.json").unlink()
    assert refused(new_run(), source) == "the earlier run has no charter (goal.json)"


def test_a_done_with_open_items_source_is_allowed(j2, source, new_run):
    edit_json(source / "summary.json", status="done_with_open_items", outcome="Done with open items: shipped as is.")
    follow = new_run()
    follow.rehydrate(source)
    assert follow.outcome == "Done with open items: shipped as is."


def test_a_source_whose_output_is_not_a_page_and_that_has_no_document_chain_is_refused(j2, source, new_run):
    rows = (source / "chat.jsonl").read_text().splitlines()
    rows[0] = json.dumps({**json.loads(rows[0]), "output": "prd"})
    (source / "chat.jsonl").write_text("\n".join(rows) + "\n")
    assert refused(new_run(), source) == "the earlier run's output is neither a folder nor a host output, so it can't be continued"


def test_a_run_that_chose_no_type_is_refused_as_having_no_page_and_no_chain(j2, source, new_run):
    """A run that stopped before the planner chose a type has `output: null` in its header (J2's `saved_run_no_type`): no page, no chain."""
    rows = (source / "chat.jsonl").read_text().splitlines()
    rows[0] = json.dumps({**json.loads(rows[0]), "output": None})
    (source / "chat.jsonl").write_text("\n".join(rows) + "\n")
    summary = json.loads((source / "summary.json").read_text())
    summary.pop("output_type", None)
    (source / "summary.json").write_text(json.dumps(summary))
    (source / "deliverables.json").unlink()      # the planner writes it when it chooses
    assert refused(new_run(), source) == "the earlier run's output is neither a folder nor a host output, so it can't be continued"


def test_a_run_named_website_continues_as_a_folder_and_a_page_run_saved_before_d840_is_refused(j2, source, new_run):
    """D841: the name "website" is a folder run like any other and continues as one; a run that saved a page before D840 (site/index.html
    or a page version) opens read-only as its files and report, so its follow-up is refused in plain words and starts a new run."""
    rows = (source / "chat.jsonl").read_text(encoding="utf-8").splitlines()
    rows[0] = json.dumps({**json.loads(rows[0]), "output": "website"})
    (source / "chat.jsonl").write_text("\n".join(rows) + "\n", encoding="utf-8")
    summary = json.loads((source / "summary.json").read_text(encoding="utf-8"))      # as a run that declared the name records it
    (source / "summary.json").write_text(json.dumps({**summary, "output_type": "website"}), encoding="utf-8")
    assert not j2.j2_types.pre_d840(str(source)), "the name alone is no page"
    follow = new_run()
    follow.rehydrate(source)
    assert follow.output == "website" and follow.doc is False and follow.folder
    (source / "site").mkdir(exist_ok=True)
    for page in ("index.html", "v3.html"):      # D841 (F7): a run of the one path is never old, whatever html its site/ holds
        (source / "site" / page).write_text("<!doctype html><html><body><h1>Brew Lab</h1></body></html>", encoding="utf-8")
        assert not j2.j2_types.pre_d840(str(source)), page
        (source / "site" / page).unlink()
    dv = json.loads((source / "deliverables.json").read_text(encoding="utf-8"))
    assert dv.pop(j2.j2_types.ONE_PATH) is True, "every run of the one path marks its deliverables.json"
    (source / "deliverables.json").write_text(json.dumps(dv), encoding="utf-8")      # as a page run saved before D840 wrote it
    for page in ("index.html", "v3.html"):
        (source / "site" / page).write_text("<!doctype html><html><body><h1>Brew Lab</h1></body></html>", encoding="utf-8")
        assert j2.j2_types.pre_d840(str(source))
        from sutra_app.engine import rehydrate as R
        got = refused(new_run(), source)
        assert got == R.PRE_D840_REFUSED and "new run" in got and "D840" in got
        (source / "site" / page).unlink()


def test_a_classic_follow_up_takes_the_earlier_runs_type_when_nothing_was_chosen_for_it(j2, source, new_run):
    follow = new_run()
    assert follow.out is None                                     # no default type: nothing is chosen until the planner or the host does
    follow.rehydrate(source)
    assert follow.output == j2.saved_output(str(source)) == deliverable(source) and follow.out is not None      # D840: the deliverable it named
    pinned = new_run()
    pinned.set_output(follow.output)
    out = pinned.out
    pinned.rehydrate(source)
    assert pinned.out is out                                      # a type the host already pinned is left as it is


def test_a_source_without_a_chat_header_is_refused(j2, source, new_run):
    rows = (source / "chat.jsonl").read_text().splitlines()
    (source / "chat.jsonl").write_text("\n".join(rows[1:]) + "\n")
    assert refused(new_run(), source) == "the earlier run's chat.jsonl has no header"


@pytest.mark.parametrize("name,why", [("documents.json", "PRE_D840_REFUSED"), ("stage-prd.json", "STAGES_REFUSED")])
def test_a_run_with_chain_files_is_refused_in_plain_words(j2, source, new_run, name, why):
    """D591: E1-b carried a document chain on; the chain is deleted, so a run that has the documents record (D841: a run saved before
    D840), or any stage file (a send after its product), is refused with a reason a person can read, and the host starts a new run."""
    from sutra_app.engine import rehydrate as R
    (source / name).write_text("{}")
    got = refused(new_run(), source)
    assert got == getattr(R, why) and "new run" in got and "Traceback" not in got


@pytest.mark.parametrize("name,reason", [("goal.json", "the earlier run has no charter (goal.json)"),
                                         ("workflows.json", "the earlier run has no workflows (workflows.json)")])
def test_a_source_without_its_charter_or_workflows_is_refused(j2, source, new_run, name, reason):
    (source / name).unlink()
    assert refused(new_run(), source) == reason


@pytest.mark.parametrize("name", ["goal.json", "workflows.json", "sections.json"])
def test_an_unreadable_file_is_refused(j2, source, new_run, name):
    (source / name).write_text("{not json")
    assert refused(new_run(), source) == f"{name} cannot be read"


def test_a_file_of_the_wrong_kind_is_refused(j2, source, new_run):
    (source / "workflows.json").write_text('{"a": 1}')
    assert refused(new_run(), source) == "workflows.json does not hold a list"


def test_a_missing_folder_is_refused(j2, new_run, tmp_path):
    assert refused(new_run(), tmp_path / "nowhere") == "the earlier run's folder is not there"


def test_a_run_that_has_already_started_cannot_be_rehydrated(j2, finished, new_run, source):
    with pytest.raises(ValueError, match="has not started"):
        finished.rehydrate(source)
    started = new_run()
    started.post("system", "Context from the team lead: hello")
    with pytest.raises(ValueError, match="has not started"):
        started.rehydrate(source)
    stray = new_run()
    (Path(stray.dir) / "chat.jsonl").write_text("{}\n")
    with pytest.raises(ValueError, match="has not started"):
        stray.rehydrate(source)


def test_a_copy_that_fails_half_way_is_undone(j2, source, new_run, monkeypatch):
    follow = new_run()
    before = dict(vars(follow)), tree_sha(Path(follow.dir))
    real, count = shutil.copyfile, itertools.count()

    def flaky(src, dst, *a, **k):
        if next(count) == 12:
            raise OSError(28, "No space left on device")
        return real(src, dst, *a, **k)
    monkeypatch.setattr(shutil, "copyfile", flaky)
    from sutra_app.engine.rehydrate import RehydrateRefused
    with pytest.raises(RehydrateRefused, match=r"could not be copied \(No space left on device\)"):
        follow.rehydrate(source)
    assert (dict(vars(follow)), tree_sha(Path(follow.dir))) == before
    assert not (Path(follow.dir) / "site").exists() and not (Path(follow.dir) / "artifacts").exists(), "no empty folders left"


# ---- the fixed system lines ------------------------------------------------------------------------------------------------
def test_the_two_system_lines_are_fixed(j2):
    from sutra_app.engine.rehydrate import continuing_line, fresh_line
    assert continuing_line("j2-20261104-100004-7f3a") == (
        "Continuing from run j2-20261104-100004-7f3a: the team keeps its charter, workflows, findings and files and treats "
        "your message as a change request.")
    assert fresh_line("j2-20261104-100004-7f3a", "the earlier run crashed") == (
        "Starting a new run. Your earlier files from run j2-20261104-100004-7f3a are in upstream/j2-20261104-100004-7f3a/ "
        "for reference. Reason: the earlier run crashed.")
    assert fresh_line("j2-x", "it was stopped. ") == "Starting a new run. Your earlier files from run j2-x are in upstream/j2-x/ for reference. Reason: it was stopped."


# ---- J2 sync 6 (D187): a follow-up never re-fires auto-reuse and does not take the earlier run's run template -------------------------------
# D841: test_the_reuse_attributes_are_named_and_a_continued_run_counts_as_having_decided retired: auto reuse and run templates went (D841): nothing of them is restored


# D841: test_a_follow_up_with_auto_reuse_on_never_scores_the_run_templates_again retired: auto reuse went (D841)


def test_a_follow_up_keeps_the_workflow_templates(j2, source, new_run):
    """P152 (D628): template state lives on disk only (workflow_templates/<wid>.json), so a follow-up must copy the folder or it
    loses every template, its stored hashes and its blame."""
    rec = {"workflow": "W-1", "version": 2, "seq": 3, "plan": "research", "sha": {"research.md": "0" * 64},
           "template": {"schema": "workflow-template/1", "unchecked": [],
                        "files": [{"path": "research.md", "format": "text", "rules": [{"rule": "min_words", "min": 1, "from": "goal"}]}]}}
    (source / "workflow_templates").mkdir()
    (source / "workflow_templates" / "W-1.json").write_text(json.dumps(rec), encoding="utf-8")
    follow = new_run()
    info = follow.rehydrate(source)
    assert "workflow_templates/W-1.json" in tree_sha(Path(follow.dir)) and info["files"] >= 1
    got = follow._tpl_records()
    assert list(got) == ["research.md"] and (got["research.md"]["wid"], got["research.md"]["version"], got["research.md"]["seq"]) == ("W-1", 2, 3)
    assert got["research.md"]["sha"] == "0" * 64
