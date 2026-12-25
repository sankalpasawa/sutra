"""D880: git gets `gh`'s login for GitHub, a run's own templates go to the shared library as ONE pull request, and only when the setting is on.

Every item, name, login, run and secret here is made up. The "shared repository" is a bare git repository in a temp folder and `gh` is never
run: the login and the pull request are stand-ins. No network is used."""
import json
import os
import threading
from types import SimpleNamespace

import pytest

from sutra_app.engine import shared_auto, shared_library, shared_repo, shared_share
from sutra_app.engine.host import finish

from test_shared_library import GIT, MADE_UP_SECRET, a_run_template, a_template, run_git, share_template, sync, world  # noqa: F401  (`world` is a fixture)

pytestmark = pytest.mark.skipif(GIT is None, reason="git is not installed")
ME = "made-up-sharer"
RUN = "j2-20260101-000000-made"
PR = "https://github.com/made-up/library/pull/7"


def made(L, name, fact, run=RUN):
    """A section template whose record says `run` made it."""
    t = a_template(L, name=name, fact=fact)
    t.made_by.run = run
    t.sha = t.compute_sha()
    return L.store(t)[0]


def ref_of(L, t, version=1):
    return ("template", {"artifact": t.artifact, "section": L.slug(t.section), "slug": L.slug(t.name), "version": version})


def run_template(L, ref="Made-up cafe menu@1", run=RUN, tid="made-up-cafe-site"):
    return L.save_run_template(L.RunTemplate.model_validate({**a_run_template(L, tid=tid, ref=ref), "made_from_run": run}))


@pytest.fixture
def desk(world, monkeypatch):  # noqa: F811
    L, shared, data, library = world
    shared.push()
    opened = []

    def no_gh(argv, timeout=0):
        raise AssertionError(f"a test ran {argv[0]}")
    monkeypatch.setattr(shared_share, "_run", no_gh)
    monkeypatch.setattr(shared_repo, "gh_login", lambda: ())

    def pr(address, branch, title, body):
        opened.append({"branch": branch, "title": title, "body": body})
        return PR
    return L, shared, data, library, opened, {"data_dir": str(data), "library": str(library), "who": lambda: ME, "names": [], "made_with": "0.0.0", "pr": pr}


def branches(shared):
    return sorted(line.split("refs/heads/")[1] for line in run_git(shared.bare, "for-each-ref", "--format=%(refname)", "refs/heads").splitlines())


def tree_of(shared, branch):
    return sorted(run_git(shared.bare, "ls-tree", "-r", "--name-only", branch).splitlines())


def turn_on(data, shared, on=True):
    (data / shared_library.SETTINGS_FILE).write_text(json.dumps({"repo": shared.address, shared_auto.SETTING: on}), encoding="utf-8")


# ---- the login ------------------------------------------------------------------------------------------------------------------
def test_git_is_given_the_gh_login_for_github_and_for_no_other_host(monkeypatch, tmp_path):
    monkeypatch.setattr(shared_repo.shutil, "which", lambda name: "/made up/bin/gh" if name == "gh" else GIT)
    assert shared_repo.gh_login() == ("-c", "credential.https://github.com.helper=!'/made up/bin/gh' auth git-credential")
    code, out, _ = shared_repo.git(["config", "--get-urlmatch", "credential.helper", "https://github.com/made-up/library.git"], cwd=str(tmp_path))
    assert code == 0 and out == "!'/made up/bin/gh' auth git-credential", "git itself reads it as the helper for a github.com address"
    code, out, _ = shared_repo.git(["config", "--get-urlmatch", "credential.helper", "https://example.com/made-up/library.git"], cwd=str(tmp_path))
    assert out != "!'/made up/bin/gh' auth git-credential", "an address on another host is asked nothing new"


def test_git_still_runs_without_the_systems_settings_and_without_gh_nothing_is_added(monkeypatch, tmp_path):
    seen = {}
    real = shared_repo.subprocess.run

    def spy(argv, **kw):
        seen["argv"], seen["env"] = list(argv), kw["env"]
        return real(argv, **kw)
    monkeypatch.setattr(shared_repo.subprocess, "run", spy)
    monkeypatch.setattr(shared_repo.shutil, "which", lambda name: None if name == "gh" else GIT)
    assert shared_repo.gh_login() == ()
    shared_repo.git(["--version"], cwd=str(tmp_path))
    assert seen["argv"] == [GIT, *shared_repo.CONFIG, "--version"] and seen["env"]["GIT_CONFIG_NOSYSTEM"] == "1" and seen["env"]["GIT_TERMINAL_PROMPT"] == "0"
    monkeypatch.setattr(shared_repo.shutil, "which", lambda name: "/bin/gh" if name == "gh" else GIT)
    shared_repo.git(["--version"], cwd=str(tmp_path))
    assert seen["argv"] == [GIT, *shared_repo.CONFIG, "-c", "credential.https://github.com.helper=!/bin/gh auth git-credential", "--version"]


# ---- one pull request for a run's items ---------------------------------------------------------------------------------------
def test_a_runs_templates_and_its_run_template_go_as_one_branch_and_one_pull_request_and_nothing_is_merged(desk):
    L, shared, data, library, opened, kw = desk
    menu, hours = made(L, "Made-up cafe menu", "made-up espresso"), made(L, "Made-up opening hours", "made-up nine to five")
    run_template(L)
    before = tree_of(shared, "main")
    got = shared_share.send_many([ref_of(L, menu), ref_of(L, hours), ("run-template", {"id": "made-up-cafe-site"})], "j2-20260101-000000-made", **kw)
    assert got["ok"] is True and got["refusal"] == "" and got["skipped"] == [] and got["pr"] == PR and got["branch"] == "share/run-j2-20260101-000000-made"
    assert [(i["kind"], i["name"], i["version"]) for i in got["sent"]] == [("template", "Made-up cafe menu", 1), ("template", "Made-up opening hours", 1), ("run-template", "made-up-cafe-site", 1)]
    assert branches(shared) == ["main", got["branch"]] and tree_of(shared, "main") == before, "nothing is merged from here"
    assert [n for n in tree_of(shared, got["branch"]) if n not in before] == [
        "run-templates/made-up-cafe-site/v1/item.json", "run-templates/made-up-cafe-site/v1/template.json",
        "templates/website/section/made-up-cafe-menu/v1/item.json", "templates/website/section/made-up-cafe-menu/v1/spec.json",
        "templates/website/section/made-up-opening-hours/v1/item.json", "templates/website/section/made-up-opening-hours/v1/spec.json"]
    assert len(opened) == 1 and opened[0]["branch"] == got["branch"] and opened[0]["title"] == "Share from a run: 3 items"
    assert "- template: Made-up cafe menu v1" in opened[0]["body"] and "- run-template: made-up-cafe-site v1" in opened[0]["body"] and "review before merging" in opened[0]["body"]
    assert run_git(shared.bare, "log", "-1", "--format=%an <%ae>", got["branch"]) == f"{ME} <{ME}@users.noreply.github.com>"
    assert not os.listdir(data / "library-shared" / "outbox"), "nothing is left behind on this computer"


def test_the_run_template_finds_its_section_template_in_the_same_send_by_the_number_it_gets_there(desk):
    L, shared, data, library, opened, kw = desk
    made(L, "Made-up cafe menu", "made-up flat white", run="j2-another-run")          # version 1 here, another run's
    mine = made(L, "Made-up cafe menu", "made-up espresso")                            # version 2 here, this run's
    run_template(L, ref="Made-up cafe menu@2")
    alone = shared_share.send_many([("run-template", {"id": "made-up-cafe-site"})], "alone", **kw)
    assert alone["ok"] is False and alone["skipped"][0]["why"].startswith("This run template uses section templates that are not in the shared library yet")
    got = shared_share.send_many([ref_of(L, mine, 2), ("run-template", {"id": "made-up-cafe-site"})], "together", **kw)
    assert got["ok"] is True and [(i["kind"], i["version"]) for i in got["sent"]] == [("template", 1), ("run-template", 1)]
    sent = json.loads(run_git(shared.bare, "show", f"{got['branch']}:run-templates/made-up-cafe-site/v1/template.json"))
    assert sent["workflows"][0]["section_template"] == "Made-up cafe menu@1", "its number in the shared repository, not the number it has here"


def test_an_item_with_a_finding_is_left_out_and_named_and_the_rest_is_sent_without_it(desk):
    L, shared, data, library, opened, kw = desk
    bad = made(L, "Made-up cafe menu", "the key is " + MADE_UP_SECRET)
    good = made(L, "Made-up opening hours", "made-up nine to five")
    run_template(L)                                                                     # names the template with the finding
    got = shared_share.send_many([ref_of(L, bad), ref_of(L, good), ("run-template", {"id": "made-up-cafe-site"})], "mixed", **kw)
    assert got["ok"] is True and [i["name"] for i in got["sent"]] == ["Made-up opening hours"]
    assert [(s["kind"], s["name"]) for s in got["skipped"]] == [("template", "Made-up cafe menu"), ("run-template", "made-up-cafe-site")]
    assert MADE_UP_SECRET not in json.dumps(got) and "Share them first" in got["skipped"][1]["why"]
    names = tree_of(shared, got["branch"])
    assert not [n for n in names if "made-up-cafe-menu" in n or n.startswith("run-templates/")], "what was left out is not in what was pushed"
    assert MADE_UP_SECRET not in run_git(shared.bare, "log", "-p", got["branch"])


def test_when_nothing_is_new_or_nothing_passes_no_branch_is_pushed_and_no_pull_request_is_opened(desk):
    L, shared, data, library, opened, kw = desk
    t = made(L, "Made-up cafe menu", "made-up espresso")
    share_template(L, shared, a_template(L))                                            # the same content is already in the shared repository
    shared.push()
    got = shared_share.send_many([ref_of(L, t)], "again", **kw)
    assert got["ok"] is False and got["refusal"] == "Nothing of this run is new to the shared library." and got["branch"] is None and got["pr"] is None
    assert got["skipped"] == [{"kind": "template", "name": "Made-up cafe menu", "why": "This is already in the shared library, as version 1."}]
    assert shared_share.send_many([], "empty", **kw)["refusal"] == "Nothing of this run is new to the shared library."
    assert branches(shared) == ["main"] and opened == []


def test_without_a_login_a_shared_library_or_a_usable_name_nothing_is_prepared(desk):
    L, shared, data, library, opened, kw = desk
    t = made(L, "Made-up cafe menu", "made-up espresso")
    assert shared_share.send_many([ref_of(L, t)], "x", **{**kw, "who": lambda: None})["refusal"] == shared_share.NO_GH
    assert shared_share.send_many([ref_of(L, t)], "Not A Branch!", **kw)["refusal"] == "This run has no name a branch can carry."
    (data / shared_library.SETTINGS_FILE).write_text("{}", encoding="utf-8")
    assert shared_share.send_many([ref_of(L, t)], "x", **kw)["refusal"] == "No shared library is set."
    assert branches(shared) == ["main"] and opened == []


def test_what_a_run_sent_is_taken_by_another_computer_once_merged_and_that_computer_never_sends_it_back(desk, tmp_path, monkeypatch):
    L, shared, data, library, opened, kw = desk
    mine = made(L, "Made-up cafe menu", "made-up espresso")
    run_template(L)
    sent = shared_auto.after_run(str(data), str(library), RUN, made_with="0.0.0", who=kw["who"], names=[], pr=kw["pr"])
    assert sent["ok"] is True and len(sent["sent"]) == 2
    run_git(shared.bare, "update-ref", "refs/heads/main", f"refs/heads/{sent['branch']}")            # the review: a person merges the pull request
    other, theirs = tmp_path / "other", tmp_path / "other" / "library"
    theirs.mkdir(parents=True)
    turn_on(other, shared)
    monkeypatch.setenv("J2_LIBRARY_DIR", str(theirs))
    got = shared_library.sync(str(other), str(theirs))
    assert got["counts"] == {"taken": 2, "shared": 0, "refused": 0} and {r["author"] for r in got["items"]} == {ME}
    assert L.get("Made-up cafe menu@1", "website", "Section").compute_sha() == mine.compute_sha(), "the other computer's library holds the same template"
    assert L.get_run_template("made-up-cafe-site").workflows[0].section_template == "Made-up cafe menu@1"
    assert shared_auto.run_refs(str(other), str(theirs), RUN) == [], "what was taken from the shared library is never sent back"
    back = shared_auto.after_run(str(other), str(theirs), RUN, who=kw["who"], names=[], pr=kw["pr"])
    assert back["ok"] is False and back["refusal"] == "This run made no template of its own." and len(opened) == 1


# ---- what a run made, and the setting ---------------------------------------------------------------------------------------
def test_only_what_this_run_made_is_listed_templates_first_and_never_one_taken_from_the_shared_library(world):  # noqa: F811
    L, shared, data, library = world
    theirs = a_template(L, name="Made-up price list", fact="made-up prices")
    theirs.made_by.run = RUN                                                            # another computer's run that happens to carry the same id
    theirs.sha = theirs.compute_sha()
    share_template(L, shared, theirs)
    shared.push()
    assert sync(world)["counts"]["taken"] == 1
    mine = made(L, "Made-up cafe menu", "made-up espresso")
    made(L, "Made-up opening hours", "made-up nine to five", run="j2-another-run")
    run_template(L)
    run_template(L, run="j2-another-run", tid="made-up-other-site")
    assert shared_auto.run_refs(str(data), str(library), RUN) == [ref_of(L, mine), ("run-template", {"id": "made-up-cafe-site"})]
    assert shared_auto.run_refs(str(data), str(library), "j2-no-such-run") == [] and shared_auto.run_refs(str(data), str(library), "") == []


def test_sending_after_a_run_is_off_unless_the_setting_is_true_and_a_shared_library_is_set(world):  # noqa: F811
    L, shared, data, library = world
    assert shared_auto.enabled(str(data)) is False, "an address alone turns nothing on"
    for value in ("true", 1, "yes", None, False):
        turn_on(data, shared, value)
        assert shared_auto.enabled(str(data)) is False
    turn_on(data, shared)
    assert shared_auto.enabled(str(data)) is True
    (data / shared_library.SETTINGS_FILE).write_text(json.dumps({shared_auto.SETTING: True}), encoding="utf-8")
    assert shared_auto.enabled(str(data)) is False, "on, but there is nowhere to send to"


def test_after_a_run_its_templates_are_sent_and_the_record_holds_names_and_numbers_only(desk):
    L, shared, data, library, opened, kw = desk
    made(L, "Made-up cafe menu", "made-up espresso")
    made(L, "Made-up opening hours", "the key is " + MADE_UP_SECRET)
    run_template(L)
    row = shared_auto.after_run(str(data), str(library), RUN, made_with="0.0.0", who=kw["who"], names=[], pr=kw["pr"])
    assert row["ok"] is True and row["pr"] == PR and row["branch"] == "share/run-j2-20260101-000000-made" and row["run"] == RUN
    assert row["sent"] == [{"kind": "template", "name": "Made-up cafe menu", "version": 1}, {"kind": "run-template", "name": "made-up-cafe-site", "version": 1}]
    assert [s["name"] for s in row["skipped"]] == ["Made-up opening hours"] and len(opened) == 1
    assert shared_auto.sent(str(data)) == [row]
    kept = (data / "library-shared" / "sent.json").read_text(encoding="utf-8")
    assert MADE_UP_SECRET not in kept and "made-up espresso" not in kept, "no text of a template is in the record"
    again = shared_auto.after_run(str(data), str(library), "j2-no-such-run", who=kw["who"], names=[], pr=kw["pr"])
    assert again["ok"] is False and again["refusal"] == "This run made no template of its own." and len(opened) == 1
    assert [r["run"] for r in shared_auto.sent(str(data))] == [RUN, "j2-no-such-run"]


def test_a_share_that_breaks_is_a_record_and_never_an_exception_and_only_the_last_runs_are_kept(world):  # noqa: F811
    L, shared, data, library = world
    made(L, "Made-up cafe menu", "made-up espresso")

    def breaks(*a, **k):
        raise RuntimeError("made-up failure")
    row = shared_auto.after_run(str(data), str(library), RUN, send=breaks)
    assert row["ok"] is False and row["refusal"] == "The items of this run could not be shared." and "made-up failure" not in json.dumps(row)
    for n in range(shared_auto.KEEP + 3):
        shared_auto.after_run(str(data), str(library), f"j2-run-{n}")
    assert len(shared_auto.sent(str(data))) == shared_auto.KEEP and shared_auto.sent(str(data))[-1]["run"] == f"j2-run-{shared_auto.KEEP + 2}"


# ---- the step at the end of a run ---------------------------------------------------------------------------------------------
def a_host(data, mock=False):
    return SimpleNamespace(paths=SimpleNamespace(data_dir=data, library_dir=data / "library", run_id=RUN), mock=mock, trace=lambda *a: None,
                           stopping=threading.Event(), task=None)


def test_the_step_is_the_last_one_and_does_nothing_while_the_setting_is_off_or_the_run_is_a_mock_run(world, monkeypatch):  # noqa: F811
    L, shared, data, library = world
    assert finish.SHARE_STEPS == (("share", finish.share),) and "share" not in [n for n, _ in finish.STEPS]
    ran = []
    quiet = (("first", lambda host: ran.append("first") or {}),)
    monkeypatch.setattr(finish, "STEPS", quiet)
    assert [r["step"] for r in finish.run_steps(a_host(data), "done")] == ["first"], "off: a run has the steps and the trace lines it always had"
    called = []
    monkeypatch.setattr(shared_auto, "after_run", lambda *a, **k: called.append(a) or {"ok": False, "pr": None, "sent": [], "skipped": []})
    with pytest.raises(finish.Skip) as off:
        finish.share(a_host(data))
    assert off.value.why == "sending a run's templates to the shared library is off"
    turn_on(data, shared)
    with pytest.raises(finish.Skip) as mock:
        finish.share(a_host(data, mock=True))
    assert mock.value.why == "a mock run shares nothing" and called == []
    rows = finish.run_steps(a_host(data), "done")
    assert [(r["step"], r["result"]) for r in rows] == [("first", "ok"), ("share", "ok")] and len(called) == 1, "on: the share is added, last"
    (data / shared_library.SETTINGS_FILE).write_text("not json", encoding="utf-8")
    assert finish.share_is_on(a_host(data)) is False


def test_the_step_sends_this_runs_items_from_the_apps_one_library_and_traces_counts_only(world, monkeypatch):  # noqa: F811
    L, shared, data, library = world
    turn_on(data, shared)
    seen = {}

    def stand_in(data_dir, lib, run_id, redact=None, made_with=""):
        seen.update(data_dir=data_dir, library=lib, run=run_id, redact=callable(redact), made_with=made_with)
        return {"ok": True, "pr": PR, "sent": [{"name": "a"}, {"name": "b"}], "skipped": [{"name": "c"}]}
    monkeypatch.setattr(shared_auto, "after_run", stand_in)
    rows = finish.run_steps(a_host(data), "done", steps=(("share", finish.share),))
    from sutra_app import __version__
    assert seen == {"data_dir": str(data), "library": str(library), "run": RUN, "redact": True, "made_with": __version__}
    assert {k: rows[0][k] for k in ("step", "result", "sent", "left_out", "pull_request", "pushed")} == {
        "step": "share", "result": "ok", "sent": 2, "left_out": 1, "pull_request": True, "pushed": True}
    assert finish.run_steps(a_host(data), "crashed") == [] and [n for n, _ in finish.STOPPED_STEPS] == ["export"], "a run that did not end well shares nothing"
